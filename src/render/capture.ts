/**
 * `render`: turn a cast into video by stepping the stage page on the recording's clock.
 *
 * Capture happens once, into a lossless RGB master. The frame at time t is the page's
 * drawing after seeking to t, so no frame depends on how fast this machine renders: a
 * slow screenshot delays the encode, never the picture. A frame whose interval holds no
 * terminal output reuses the previous screenshot. The viewport is the stage's own size
 * (the window plus a margin), so the video is cropped to the terminal.
 *
 * Every delivery (web MP4, README GIF) is then derived from the master by ffmpeg, so
 * `verify`, which reads the master, checks the same frames every delivery shows.
 */

import { type ChildProcess, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { CliError } from '../core/errors.js';
import { FONT_FAMILY, missingFaces } from './fonts.js';
import { publish, temporarySibling, writeJsonAtomic } from '../core/fsutil.js';
import {
  type Provenance,
  provenance,
  receiptRelative,
  type SourceState,
  sourceState,
} from '../core/provenance.js';
import {
  type DeliveryName,
  masterArgs,
  type ProfileName,
  profile as getProfile,
} from '../core/profiles.js';
import type { DeliveryReceiptKind } from '../core/receipts.js';
import type { ResolvedSetting, Settings, Source, VideoSettings } from '../core/settings.js';
import { type ChromePage, findChrome, launchChrome } from './chrome.js';
import { encodeFrames } from './encoder.js';
import { stageAddress, startStageServer } from './server.js';
import { findProgram, programVersion, requireEncoderFor, whichProgram } from '../core/tools.js';
import { type Budget, budget } from '../verify/budget.js';

export interface RenderOptions {
  profile?: string;
  /** Terminal appearance and video settings, resolved (src/core/settings.ts). */
  settings: Pick<Settings, 'terminal' | 'video'>;
  /** Each setting's source, recorded in the receipt. */
  sources?: readonly ResolvedSetting[];
  chromePath?: string;
  /** Keep the lossless master here; otherwise it is a temporary. */
  masterPath?: string;
  onProgress?: (done: number, total: number) => void;
}

export interface Capture {
  master: string;
  fps: number;
  scale: number;
  /** CSS pixels of background around the window; null when derived from a kept master. */
  margin: number | null;
  width: number;
  height: number;
  frames: number;
  screenshots: number;
  cast_duration_seconds: number;
  capture_seconds: number;
  chromium: string;
}

export interface StreamInfo {
  /** Pixels, as the file stores them. */
  width?: number;
  height?: number;
  codec?: string;
  profile?: string;
  level?: string;
  /** What a `<source type>` names, as RFC 6381 has it, for the streams vidtk makes. */
  codecs?: string;
  pix_fmt?: string;
  color_space?: string;
  color_transfer?: string;
  color_primaries?: string;
}

export interface RenderReceipt {
  kind: Extract<DeliveryReceiptKind, 'vidtk.render'>;
  video: string;
  /** The cast the video shows, when known. */
  cast: string | null;
  profile: ProfileName;
  capture: Omit<Capture, 'master'> & { master: string | null };
  encoder_args: string[];
  /** The render's settings, each with where its value came from. */
  settings: Record<string, { value: unknown; source: Source }>;
  stream: StreamInfo;
  /** The delivery's size, and its budget when one is set. */
  size: Budget;
  tools: Record<string, string>;
  provenance: Provenance;
}

interface StageInfo {
  size: { width: number; height: number };
  duration: number;
  eventTimes: number[];
}

/** The receipt beside a video: `demo.mp4` → `demo.mp4.json`, so each delivery has its own. */
export function videoReceiptPath(videoPath: string): string {
  return `${videoPath}.json`;
}

function exited(child: ChildProcess, what: string): Promise<void> {
  return new Promise((resolve, reject) => {
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new CliError(`${what} exited with status ${String(code)}`, 1));
      }
    });
  });
}

/**
 * Wait, at most 30 s, for the stage to say it is ready or why it failed; return the
 * failure, or undefined. An evaluation can land while the page is still navigating and
 * be refused; it is simply asked again.
 */
async function stageOutcome(page: ChromePage): Promise<string | undefined> {
  const deadline = Date.now() + 30_000;
  for (;;) {
    try {
      const state = await page.evaluate<{ ready: boolean; error?: string }>(
        "({ ready: 'stageReady' in window, error: window.stageError })",
      );
      if (state.error) {
        return state.error;
      }
      if (state.ready) {
        return undefined;
      }
    } catch {
      // The page is between documents; ask again.
    }
    if (Date.now() > deadline) {
      throw new CliError('the stage page did not become ready in 30 s', 1);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
}

/** Capture a cast into a lossless RGB master at `masterPath`. */
export async function capture(
  castPath: string,
  masterPath: string,
  options: RenderOptions,
): Promise<Capture> {
  if (!existsSync(castPath)) {
    throw new CliError(`cast not found: ${castPath}`);
  }
  const { video, terminal } = options.settings;
  if (terminal.font_family === FONT_FAMILY && missingFaces().length > 0) {
    throw new CliError('fonts are missing or unverified: run `vidtk fonts`');
  }
  const { fps, scale, margin } = video;
  const ffmpeg = findProgram('ffmpeg');
  const executable = findChrome(options.chromePath);
  if (executable === undefined) {
    throw new CliError('no Chrome found: install Google Chrome or Chromium, or set CHROME_PATH');
  }

  const server = await startStageServer(castPath);
  const browser = await launchChrome(executable).catch(async (error: unknown) => {
    await server.close();
    throw error;
  });
  const started = performance.now();
  const temporary = temporarySibling(masterPath);
  /** Size the page in CSS pixels at the capture scale, as a viewport would be. */
  const resize = (width: number, height: number): Promise<unknown> =>
    browser.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: scale,
      mobile: false,
      screenWidth: width,
      screenHeight: height,
    });
  // Everything after the launch is inside the try, so the finally stops Chrome and the
  // server however the capture ends.
  try {
    mkdirSync(dirname(masterPath), { recursive: true });
    // Lay out in a viewport larger than any window, then shrink it to the stage.
    await resize(4000, 3000);
    await browser.send('Page.navigate', {
      url: stageAddress(server.url, 'capture', { terminal, video }),
    });
    const failure = await stageOutcome(browser);
    if (failure) {
      throw new CliError(`stage failed: ${failure}`);
    }
    const stage = await browser.evaluate<StageInfo>(
      '({ size: window.stage.size, duration: window.stage.duration, eventTimes: window.stage.eventTimes })',
    );
    await resize(stage.size.width, stage.size.height);
    // A metrics override takes effect on a later frame. Wait until the page has painted at
    // the stage's size, with its fonts ready, before the first capture; otherwise a slow
    // host captures the layout from before the resize. Playwright's screenshot did the
    // same through its preparation round trips.
    const painted = await browser.evaluate<string>(
      'document.fonts.ready.then(() => new Promise((resolve) => requestAnimationFrame(() => ' +
        "requestAnimationFrame(() => resolve(innerWidth + 'x' + innerHeight)))))",
    );
    if (painted !== `${stage.size.width}x${stage.size.height}`) {
      throw new CliError(
        `stage painted at ${painted}, not ${stage.size.width}x${stage.size.height}`,
      );
    }
    const clip = { x: 0, y: 0, width: stage.size.width, height: stage.size.height, scale: 1 };
    const screenshot = async (): Promise<Buffer> => {
      const { data } = (await browser.send('Page.captureScreenshot', {
        format: 'png',
        clip,
        captureBeyondViewport: false,
      })) as {
        data: string;
      };
      return Buffer.from(data, 'base64');
    };

    const total = Math.ceil((stage.duration + video.hold_end) * fps);
    const args = [
      '-y',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      String(fps),
      '-i',
      '-',
      ...masterArgs(fps),
      '-r',
      String(fps),
      temporary,
    ];
    const screenshots = await encodeFrames(ffmpeg, args, async (send) => {
      let frame: Buffer | undefined;
      let cursor = 0;
      let taken = 0;
      for (let i = 0; i < total; i++) {
        const t = Math.min(i / fps, stage.duration);
        let changed = frame === undefined;
        while (cursor < stage.eventTimes.length && stage.eventTimes[cursor]! <= t) {
          cursor++;
          changed = true;
        }
        if (changed) {
          await browser.evaluate(`window.stage.seek(${JSON.stringify(t)})`);
          frame = await screenshot();
          taken++;
        }
        await send(frame!);
        if (i % fps === 0) {
          options.onProgress?.(i, total);
        }
      }
      return taken;
    });
    publish(temporary, masterPath);
    return {
      master: masterPath,
      fps,
      scale,
      margin,
      width: stage.size.width * scale,
      height: stage.size.height * scale,
      frames: total,
      screenshots,
      cast_duration_seconds: stage.duration,
      capture_seconds: Math.round(performance.now() - started) / 1000,
      chromium: browser.version,
    };
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  } finally {
    await browser.close();
    await server.close();
  }
}

/**
 * A stream's level as people write it, and its RFC 6381 codecs string, from what ffprobe
 * reports: H.264's `level_idc` (40 is 4.0), or AV1's `seq_level_idx` (9 is 4.1). The
 * string is made only for what vidtk encodes: H.264 High, and AV1 Main, 8-bit 4:2:0, in
 * the Main tier SVT-AV1 writes.
 */
export function levelAndCodecs(
  codec: string | undefined,
  profile: string | undefined,
  level: number,
  pixFmt: string | undefined,
): { level?: string; codecs?: string } {
  if (codec === 'av1' && level >= 0 && level < 24) {
    const named = `${String(2 + Math.floor(level / 4))}.${String(level % 4)}`;
    return profile === 'Main' && pixFmt === 'yuv420p'
      ? { level: named, codecs: `av01.0.${String(level).padStart(2, '0')}M.08` }
      : { level: named };
  }
  if (codec === 'h264' && level > 0) {
    const named = (level / 10).toFixed(1);
    return profile === 'High'
      ? { level: named, codecs: `avc1.6400${level.toString(16).toUpperCase().padStart(2, '0')}` }
      : { level: named };
  }
  return level > 0 ? { level: (level / 10).toFixed(1) } : {};
}

/** Codec, level, and colour tags of the first video stream, as ffprobe reports them. */
export function probe(videoPath: string): StreamInfo {
  const ffprobe = whichProgram('ffprobe');
  if (!ffprobe) {
    return {};
  }
  const result = spawnSync(
    ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height,codec_name,profile,level,pix_fmt,color_space,color_transfer,color_primaries',
      '-of',
      'json',
      videoPath,
    ],
    { encoding: 'utf8' },
  );
  const stream =
    (JSON.parse(result.stdout || '{}') as { streams?: Record<string, unknown>[] }).streams?.[0] ??
    {};
  const pick = (key: string): string | undefined =>
    typeof stream[key] === 'string' ? stream[key] : undefined;
  const { level, codecs } = levelAndCodecs(
    pick('codec_name'),
    pick('profile'),
    typeof stream.level === 'number' ? stream.level : -1,
    pick('pix_fmt'),
  );
  const info: StreamInfo = {};
  for (const key of ['width', 'height'] as const) {
    const pixels = stream[key];
    if (typeof pixels === 'number') {
      info[key] = pixels;
    }
  }
  for (const [key, value] of [
    ['codec', pick('codec_name')],
    ['profile', pick('profile')],
    ['level', level],
    ['codecs', codecs],
    ['pix_fmt', pick('pix_fmt')],
    ['color_space', pick('color_space')],
    ['color_transfer', pick('color_transfer')],
    ['color_primaries', pick('color_primaries')],
  ] as const) {
    if (value !== undefined) {
      (info as Record<string, string>)[key] = value;
    }
  }
  return info;
}

/** Describe an existing master from its stream, for deriving deliveries from it later. */
export function masterInfo(masterPath: string, scale: number): Capture {
  if (!existsSync(masterPath)) {
    throw new CliError(`master not found: ${masterPath}`);
  }
  const ffprobe = findProgram('ffprobe');
  const result = spawnSync(
    ffprobe,
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-count_packets',
      '-show_entries',
      'stream=width,height,r_frame_rate,nb_read_packets',
      '-of',
      'json',
      masterPath,
    ],
    { encoding: 'utf8' },
  );
  const stream = (
    JSON.parse(result.stdout || '{}') as { streams?: Record<string, string | number>[] }
  ).streams?.[0];
  if (!stream) {
    throw new CliError(`cannot read a video stream from ${masterPath}`);
  }
  const [num, den] = String(stream.r_frame_rate).split('/').map(Number);
  return {
    master: masterPath,
    fps: Math.round((num ?? 60) / (den === undefined || den === 0 || Number.isNaN(den) ? 1 : den)),
    scale,
    margin: null,
    width: Number(stream.width),
    height: Number(stream.height),
    frames: Number(stream.nb_read_packets),
    screenshots: 0,
    cast_duration_seconds: 0,
    capture_seconds: 0,
    chromium: 'unknown (derived from an existing master)',
  };
}

/** Derive a delivery from a master, terminal or GUI, with ffmpeg. */
export async function deliver(
  captured: Pick<Capture, 'master' | 'width' | 'height' | 'fps' | 'scale' | 'frames'>,
  videoPath: string,
  profileName: DeliveryName,
  video: VideoSettings,
): Promise<string[]> {
  const ffmpeg = findProgram('ffmpeg');
  requireEncoderFor(ffmpeg, profileName);
  const args = getProfile(profileName).deriveArgs(
    {
      width: captured.width,
      height: captured.height,
      fps: captured.fps,
      scale: captured.scale,
      frames: captured.frames,
    },
    video,
  );
  mkdirSync(dirname(videoPath), { recursive: true });
  const temporary = temporarySibling(videoPath);
  try {
    const child = spawn(
      ffmpeg,
      ['-y', '-loglevel', 'error', '-i', captured.master, ...args, temporary],
      // SVT-AV1 logs its configuration at info level on its own; keep its warnings.
      { stdio: ['ignore', 'inherit', 'inherit'], env: { ...process.env, SVT_LOG: '2' } },
    );
    await exited(child, 'ffmpeg');
    publish(temporary, videoPath);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  return args;
}

/**
 * Whether a setting shaped a render in `profile`: the channel, capture and appearance,
 * and the profile's own knobs. A delivery `derived` from a kept master was shaped only by
 * the channel, the scale its master was read at, and its own knobs: the capture's rate,
 * margin, and appearance are in the master, whatever this command's settings say.
 */
export function renderSettingFor(profile: ProfileName, key: string, derived: boolean): boolean {
  if (derived) {
    return key === 'channel' || key === 'video.scale' || key.startsWith(`video.${profile}.`);
  }
  return (
    key === 'channel' ||
    /^video\.(fps|scale|margin|hold_end)$/.test(key) ||
    /^terminal\.(font_size|font_family|line_height|theme)/.test(key) ||
    key.startsWith(`video.${profile}.`)
  );
}

/**
 * Write the receipt beside a delivered video and return it. `source` is the repository
 * state of the cast's directory from before the command wrote anything, as `sourceState`
 * read it then.
 */
export function writeRenderReceipt(
  castPath: string | null,
  videoPath: string,
  profileName: ProfileName,
  captured: Capture,
  encoderArgs: string[],
  masterKept: boolean,
  source: SourceState | null,
  sources: readonly ResolvedSetting[] = [],
): RenderReceipt {
  const ffmpeg = findProgram('ffmpeg');
  const { master, ...captureFields } = captured;
  const receiptFile = videoReceiptPath(videoPath);
  const keptMaster = masterKept && master !== videoPath ? master : null;
  const receipt: RenderReceipt = {
    kind: 'vidtk.render',
    video: receiptRelative(receiptFile, videoPath),
    cast: castPath === null ? null : receiptRelative(receiptFile, castPath),
    profile: profileName,
    capture: { ...captureFields, master: masterKept ? receiptRelative(receiptFile, master) : null },
    encoder_args: encoderArgs,
    settings: Object.fromEntries(
      sources
        // masterInfo reads a kept master back with no margin; a capture always has one.
        .filter((s) => renderSettingFor(profileName, s.key, captured.margin === null))
        .map((s) => [s.key, { value: s.value, source: s.source }]),
    ),
    stream: probe(videoPath),
    size: budget(
      videoPath,
      profileName,
      profileName === 'master'
        ? null
        : ((sources.find((s) => s.key === `video.${profileName}.max_bytes`)?.value as
            number | null | undefined) ?? null),
    ),
    tools: {
      chromium: captured.chromium,
      ffmpeg: programVersion(ffmpeg, ['-version']),
      node: process.version,
    },
    provenance: provenance(receiptFile, source, {
      sources: [],
      outputs: [castPath, keptMaster, videoPath].filter((file): file is string => file !== null),
    }),
  };
  writeJsonAtomic(receiptFile, receipt);
  return receipt;
}

/** Capture a cast and deliver it in one profile, writing the video and its receipt. */
export async function render(
  castPath: string,
  videoPath: string,
  options: RenderOptions,
): Promise<RenderReceipt> {
  const chosen = getProfile(options.profile ?? 'web');
  requireEncoderFor(findProgram('ffmpeg'), chosen.name); // before the capture, not after
  const keepMaster = chosen.name === 'master' ? videoPath : options.masterPath;
  const masterPath = keepMaster ?? temporarySibling(`${videoPath}.master.mp4`);
  const source = sourceState(dirname(castPath));
  try {
    const captured = await capture(castPath, masterPath, options);
    const args =
      chosen.name === 'master'
        ? masterArgs(captured.fps)
        : await deliver(captured, videoPath, chosen.name, options.settings.video);
    return writeRenderReceipt(
      castPath,
      videoPath,
      chosen.name,
      captured,
      args,
      keepMaster !== undefined,
      source,
      options.sources,
    );
  } finally {
    if (!keepMaster) {
      rmSync(masterPath, { force: true });
    }
  }
}
