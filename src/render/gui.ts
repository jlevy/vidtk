/**
 * GUI render: a take to a lossless master, by stepping the GUI stage (stage/gui.html) on
 * the take's clock, and a still drawn by the stage itself.
 *
 * Ported from gui-demo's `render.mjs`, whose capture loop was cli-animate's: the frame at
 * time t is the stage's drawing after seeking to t, so no frame depends on how fast this
 * machine draws. A frame whose time holds no change of the stage's state repeats the one
 * before. Several Chrome windows draw different frames at once, since a frame's picture
 * depends only on its time, and the pipe to ffmpeg still takes them in order. After each
 * seek the loop also keeps what the stage drew (`describe`), as the composite, for the
 * cursor and caption checks. Every delivery but the still is then derived from the master
 * (src/render/capture.ts, `deliver`), so `verify`, which reads the master, checks the
 * frames every delivery shows.
 */

import type { ChildProcess } from 'node:child_process';
import { mkdirSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { performance } from 'node:perf_hooks';
import { openChromeSession, type ChromeSession } from '../backends/chrome/session.js';
import { spawn } from '../core/commands.js';
import { composeStage, type ComposeOptions } from '../core/composition.js';
import { CliError } from '../core/errors.js';
import { publish, temporarySibling, writeFileAtomic, writeJsonAtomic } from '../core/fsutil.js';
import { type DeliveryName, masterArgs, type ProfileName } from '../core/profiles.js';
import { type Provenance, provenance, receiptRelative } from '../core/provenance.js';
import type { ResolvedSetting, Settings, Source } from '../core/settings.js';
import { type StageData, stageSize } from '../core/overlays.js';
import { PACKAGE_ROOT, STAGE_DIR } from '../core/paths.js';
import { findProgram, programVersion } from '../core/tools.js';
import { onStop } from '../gui/lifecycle.js';
import { type Budget, budget } from '../verify/budget.js';
import { deliver, probe, type StreamInfo, videoReceiptPath } from './capture.js';
import { requestPath } from './server.js';
import type { Drawn } from '../stage/gui.js';

/**
 * Chrome windows that draw and screenshot the stage at once. gui-demo measured a render of
 * 846 frames of a 2560x2024 stage on 10 cores: one PNG screenshot took 0.23 s of the 0.30 s
 * each frame cost, nearly all of it Chrome's PNG encode, so the work spreads across
 * windows. The receipt's `phase_seconds` has each render's own split.
 */
const RENDER_WORKERS = 4;
/**
 * Pictures a window may hold ahead of the frame being written, so the PNGs held (about
 * 1.8 MB each at gui-demo's stage size) stay a few tens of MB.
 */
const LOOKAHEAD_PER_WORKER = 3;
/** How long the stage may take to load its data and first picture. */
const STAGE_LOAD_MS = 30_000;
const STAGE_POLL_MS = 50;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
};

/** The stage's own files, as built: the page, its script, and the module both share. */
const STAGE_FILES: Record<string, string> = {
  '/': join(STAGE_DIR, 'gui.html'),
  '/gui.html': join(STAGE_DIR, 'gui.html'),
  '/stage/gui.js': join(PACKAGE_ROOT, 'dist', 'src', 'stage', 'gui.js'),
  '/core/overlays.js': join(PACKAGE_ROOT, 'dist', 'src', 'core', 'overlays.js'),
};

/** `relative` under `root`, or undefined if it would escape it. */
function within(root: string, relative: string): string | undefined {
  const path = normalize(join(root, relative));
  return path.startsWith(root.endsWith(sep) ? root : root + sep) ? path : undefined;
}

export interface GuiStageServer {
  url: string;
  close(): Promise<void>;
}

/**
 * Serve the GUI stage and one take on this machine: the stage's files, the take's stage
 * data at `/take/stage.json`, and its frames under `/take/frames/`.
 */
export async function startGuiStageServer(
  takeDir: string,
  data: StageData,
  port = 0,
): Promise<GuiStageServer> {
  const stageJson = JSON.stringify(data);
  let actualPort = port;
  const server: Server = createServer((request, response) => {
    const asked = requestPath(request, actualPort);
    if ('status' in asked) {
      response.writeHead(asked.status).end();
      return;
    }
    const pathname = asked.path;
    if (pathname === '/take/stage.json') {
      response.writeHead(200, { 'content-type': TYPES['.json']!, 'cache-control': 'no-store' });
      response.end(stageJson);
      return;
    }
    const file = pathname.startsWith('/take/frames/')
      ? within(join(takeDir, 'frames'), pathname.slice('/take/frames/'.length))
      : STAGE_FILES[pathname];
    if (file === undefined) {
      response.writeHead(404).end();
      return;
    }
    readFile(file).then(
      (body) => {
        response.writeHead(200, {
          'content-type': TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        response.end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address();
  actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    url: `http://127.0.0.1:${actualPort}`,
    close: onStop(
      () =>
        new Promise<void>((resolve) =>
          server.close(() => {
            resolve();
          }),
        ),
    ),
  };
}

/** One output frame's picture as the stage drew it, for the cursor and caption checks. */
export type CompositeEntry = { frame: number; t: number } & Drawn;

export interface GuiCapture {
  master: string;
  fps: number;
  scale: number;
  width: number;
  height: number;
  frames: number;
  screenshots: number;
  take_duration_seconds: number;
  capture_seconds: number;
  chromium: string;
  /** Where the capture's time went, in seconds, summed over the windows. */
  phase_seconds: Record<string, number>;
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

/** ffmpeg reading pictures on its stdin, with back-pressure, and a way to stop it at once. */
function framePipe(args: string[]): {
  send(frame: Buffer): Promise<void>;
  finish(): Promise<void>;
  abort(): Promise<void>;
} {
  const child = spawn(findProgram('ffmpeg'), args, { stdio: ['pipe', 'inherit', 'inherit'] });
  // If ffmpeg dies, report its exit status rather than a broken pipe.
  let failed: Error | undefined;
  const done = exited(child, 'ffmpeg').catch((error: unknown) => {
    failed = error instanceof Error ? error : new Error(String(error));
  });
  const stdin = child.stdin;
  stdin.on('error', () => undefined);
  return {
    send(frame) {
      if (failed) {
        return Promise.reject(failed);
      }
      return new Promise((resolve) => {
        if (stdin.write(frame)) {
          resolve();
          return;
        }
        const settle = (): void => {
          stdin.off('drain', settle);
          stdin.off('close', settle);
          resolve();
        };
        stdin.on('drain', settle);
        stdin.on('close', settle);
      });
    },
    async finish() {
      stdin.end();
      await done;
      if (failed) {
        throw failed;
      }
    },
    async abort() {
      stdin.destroy();
      child.kill('SIGKILL');
      await done;
    },
  };
}

/** Open the stage and wait for its page script within one startup bound. */
async function openStagePage(session: ChromeSession, url: string): Promise<void> {
  const deadline = Date.now() + STAGE_LOAD_MS;
  await session.call('Page.navigate', { url }, STAGE_LOAD_MS);
  for (;;) {
    const state = await session
      .evaluate<{ ready: boolean; error?: string }>(
        "({ ready: 'stageReady' in window, error: window.stageError })",
        Math.max(1, deadline - Date.now()),
      )
      .catch(() => ({ ready: false, error: undefined }));
    if (state.error !== undefined) {
      throw new CliError(`stage failed: ${state.error}`, 1);
    }
    if (state.ready) {
      return;
    }
    if (Date.now() > deadline) {
      throw new CliError(`the stage did not load in ${STAGE_LOAD_MS / 1000} s`, 1);
    }
    await new Promise((resolve) => setTimeout(resolve, STAGE_POLL_MS));
  }
}

export interface StageCaptureOptions {
  /** The stage's size in CSS pixels, and device pixels per CSS pixel. */
  size: { width: number; height: number };
  scale: number;
  fps: number;
  /** Seconds the last frame is held after the take ends. */
  holdEnd: number;
  workers?: number;
  executable?: string;
  onProgress?: (done: number, total: number) => void;
}

/**
 * Capture a stage page at `pageUrl` (one that keeps the seek contract) into a lossless
 * master at `masterPath`, and return the composite: what each new picture drew.
 */
export async function captureStage(
  pageUrl: string,
  masterPath: string,
  options: StageCaptureOptions,
): Promise<{ capture: GuiCapture; composite: CompositeEntry[] }> {
  const { size, scale, fps } = options;
  const workerCount = Math.max(1, options.workers ?? RENDER_WORKERS);
  const started = performance.now();
  const sessions: ChromeSession[] = [];
  mkdirSync(dirname(masterPath), { recursive: true });
  const temporary = temporarySibling(masterPath);
  let pipe: ReturnType<typeof framePipe> | null = null;
  try {
    const openStage = async (): Promise<ChromeSession> => {
      const session = await openChromeSession({
        window: { ...size, scale, theme: 'light' },
        ...(options.executable === undefined ? {} : { executable: options.executable }),
      });
      sessions.push(session);
      await openStagePage(session, pageUrl);
      return session;
    };
    // Let every opening session register before a failure can close the set.
    const opened = await Promise.allSettled(Array.from({ length: workerCount }, openStage));
    const failure = opened.find((result) => result.status === 'rejected');
    if (failure !== undefined) {
      const error: unknown = failure.reason;
      throw error instanceof Error
        ? error
        : new Error('could not open the GUI stage', { cause: error });
    }
    const firstOpened = opened[0];
    if (firstOpened?.status !== 'fulfilled') {
      throw new CliError('no stage window opened', 1);
    }
    const first = firstOpened.value;
    const stage = await first.evaluate<{
      size: { width: number; height: number };
      duration: number;
      eventTimes: number[];
    }>(
      '({ size: window.stage.size, duration: window.stage.duration, eventTimes: window.stage.eventTimes })',
    );
    if (stage.size.width !== size.width || stage.size.height !== size.height) {
      throw new CliError(
        `the stage is ${stage.size.width}x${stage.size.height}, not ${size.width}x${size.height}`,
        1,
      );
    }

    const total = Math.ceil((stage.duration + options.holdEnd) * fps);
    // Which output frames draw a new picture: the first, and each the stage's state
    // changes at. The rest repeat the frame before.
    const jobs: { frame: number; t: number }[] = [];
    const jobOf: number[] = [];
    for (let i = 0, cursor = 0; i < total; i++) {
      const t = Math.min(i / fps, stage.duration);
      let changed = jobs.length === 0;
      while (cursor < stage.eventTimes.length && stage.eventTimes[cursor]! <= t) {
        cursor++;
        changed = true;
      }
      if (changed) {
        jobs.push({ frame: i, t });
      }
      jobOf.push(jobs.length - 1);
    }

    const running = framePipe([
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
    ]);
    pipe = running;
    const phase = { seek: 0, screenshot: 0, send: 0 };
    interface Slot {
      picture: Promise<{ drawn: Drawn; png: Buffer }>;
      resolve(value: { drawn: Drawn; png: Buffer }): void;
      reject(error: unknown): void;
    }
    const pictures: (Slot | undefined)[] = jobs.map(() => {
      const slot = {} as Slot;
      slot.picture = new Promise((resolve, reject) => {
        slot.resolve = resolve;
        slot.reject = reject;
      });
      slot.picture.catch(() => undefined);
      return slot;
    });
    // Windows take jobs in order and stay within the lookahead of the one being written,
    // which bounds the PNGs held in memory.
    const progress = { next: 0, written: 0, stopped: false };
    let waiting: (() => void)[] = [];
    const wake = (): void => {
      const woken = waiting;
      waiting = [];
      for (const resume of woken) {
        resume();
      }
    };
    const stopped = (): boolean => progress.stopped;
    const work = async (session: ChromeSession): Promise<void> => {
      while (!stopped() && progress.next < jobs.length) {
        const job = progress.next++;
        while (!stopped() && job - progress.written >= workerCount * LOOKAHEAD_PER_WORKER) {
          await new Promise<void>((resume) => waiting.push(resume));
        }
        if (stopped()) {
          return;
        }
        try {
          const seekStarted = performance.now();
          const drawn = await session.evaluate<Drawn>(
            `window.stage.seek(${JSON.stringify(jobs[job]!.t)}).then(() => window.stage.describe())`,
          );
          const shotStarted = performance.now();
          const shot = (await session.call('Page.captureScreenshot', {
            format: 'png',
            optimizeForSpeed: true,
          })) as { data: string };
          phase.seek += shotStarted - seekStarted;
          phase.screenshot += performance.now() - shotStarted;
          pictures[job]!.resolve({ drawn, png: Buffer.from(shot.data, 'base64') });
        } catch (error) {
          // Every picture still owed fails with this one, so the writer does not wait on a
          // job no window will take.
          progress.stopped = true;
          for (const slot of pictures) {
            slot?.reject(error);
          }
          wake();
          return;
        }
      }
    };
    const workers = sessions.map(work);

    let frame: Buffer | undefined;
    const composite: CompositeEntry[] = [];
    let shownJob = -1;
    for (let i = 0; i < total; i++) {
      if (jobOf[i] !== shownJob) {
        shownJob = jobOf[i]!;
        const { drawn, png } = await pictures[shownJob]!.picture;
        pictures[shownJob] = undefined;
        composite.push({ frame: i, t: jobs[shownJob]!.t, ...drawn });
        frame = png;
        progress.written = shownJob;
        wake();
      }
      const sendStarted = performance.now();
      await running.send(frame!);
      phase.send += performance.now() - sendStarted;
      if (i % fps === 0) {
        options.onProgress?.(i, total);
      }
    }
    await Promise.all(workers);
    const drainStarted = performance.now();
    await running.finish();
    const drainSeconds = (performance.now() - drainStarted) / 1000;
    publish(temporary, masterPath);
    const tenths = (ms: number): number => Math.round(ms / 100) / 10;
    return {
      capture: {
        master: masterPath,
        fps,
        scale,
        width: stage.size.width * scale,
        height: stage.size.height * scale,
        frames: total,
        screenshots: jobs.length,
        take_duration_seconds: stage.duration,
        capture_seconds: Math.round(performance.now() - started) / 1000,
        chromium: first.version,
        phase_seconds: {
          workers: workerCount,
          seek: tenths(phase.seek),
          screenshot: tenths(phase.screenshot),
          send_to_ffmpeg: tenths(phase.send),
          encode_drain: Math.round(drainSeconds * 10) / 10,
        },
      },
      composite,
    };
  } catch (error) {
    // ffmpeg is still reading stdin when the frame loop throws.
    await pipe?.abort();
    rmSync(temporary, { force: true });
    throw error;
  } finally {
    await Promise.all(sessions.map((session) => session.close()));
  }
}

export interface GuiRenderOptions {
  fps: number;
  holdEnd: number;
  compose: ComposeOptions;
  workers?: number;
  executable?: string;
  onProgress?: (done: number, total: number) => void;
}

/** The composite's file beside a master: `demo.master.mp4` → `demo.composite.jsonl`. */
export function compositePath(masterPath: string): string {
  return masterPath.replace(/(\.master)?\.mp4$/, '') + '.composite.jsonl';
}

/**
 * Capture a take into a lossless master, and write the composite beside it. Returns the
 * capture and the stage data it drew.
 */
export async function renderGuiMaster(
  takeDir: string,
  masterPath: string,
  options: GuiRenderOptions,
): Promise<{ capture: GuiCapture; data: StageData }> {
  const composeStarted = performance.now();
  const data = composeStage(takeDir, options.compose);
  const composeSeconds = Math.round((performance.now() - composeStarted) / 100) / 10;
  const server = await startGuiStageServer(takeDir, data);
  try {
    const { capture, composite } = await captureStage(
      `${server.url}/gui.html?mode=capture&fps=${String(options.fps)}`,
      masterPath,
      {
        size: stageSize(data),
        scale: data.window.scale,
        fps: options.fps,
        holdEnd: options.holdEnd,
        ...(options.workers === undefined ? {} : { workers: options.workers }),
        ...(options.executable === undefined ? {} : { executable: options.executable }),
        ...(options.onProgress === undefined ? {} : { onProgress: options.onProgress }),
      },
    );
    writeFileAtomic(
      compositePath(masterPath),
      `${composite.map((entry) => JSON.stringify(entry)).join('\n')}\n`,
    );
    return {
      capture: { ...capture, phase_seconds: { compose: composeSeconds, ...capture.phase_seconds } },
      data,
    };
  } finally {
    await server.close();
  }
}

export interface StillOptions {
  compose: ComposeOptions;
  /** Seconds into the take; null is its end, which shows the outcome. */
  at: number | null;
  /** The PNG's width in pixels; null is the window's own scale. */
  width: number | null;
  executable?: string;
}

/**
 * A still: one moment of the take drawn once, the window alone on a transparent
 * background with room for its shadow (stage/gui.html, `still=1`), as a PNG.
 */
export async function renderGuiStill(
  takeDir: string,
  file: string,
  options: StillOptions,
): Promise<{
  file: string;
  width: number;
  height: number;
  scale: number;
  at: number;
  chromium: string;
}> {
  const data = composeStage(takeDir, options.compose);
  const size = stageSize(data, { still: true });
  const scale = options.width === null ? data.window.scale : options.width / size.width;
  const at = Math.min(Math.max(options.at ?? data.duration, 0), data.duration);
  const server = await startGuiStageServer(takeDir, data);
  let session: ChromeSession | null = null;
  try {
    session = await openChromeSession({
      window: { ...size, scale, theme: 'light' },
      ...(options.executable === undefined ? {} : { executable: options.executable }),
    });
    await session.call('Emulation.setDefaultBackgroundColorOverride', {
      color: { r: 0, g: 0, b: 0, a: 0 },
    });
    await openStagePage(session, `${server.url}/gui.html?mode=capture&still=1`);
    const drawn = await session.evaluate<{ width: number; height: number }>('window.stage.size');
    if (drawn.width !== size.width || drawn.height !== size.height) {
      throw new CliError(
        `the still stage is ${drawn.width}x${drawn.height}, not ${size.width}x${size.height}`,
        1,
      );
    }
    await session.evaluate(`window.stage.seek(${JSON.stringify(at)})`);
    const { data: png } = (await session.call('Page.captureScreenshot', { format: 'png' })) as {
      data: string;
    };
    mkdirSync(dirname(file), { recursive: true });
    writeFileAtomic(file, Buffer.from(png, 'base64'));
    return {
      file,
      width: Math.round(size.width * scale),
      height: Math.round(size.height * scale),
      scale,
      at,
      chromium: session.version,
    };
  } finally {
    await session?.close();
    await server.close();
  }
}

/** The stage options a scenario's settings choose: overlays, caption, zoom, and stage. */
export function guiCompose(settings: {
  video: { overlays: boolean };
  captions: { min_seconds: number; fade: number };
  zoom: { ramp: number };
  stage: Settings['stage'];
}): Required<ComposeOptions> {
  return {
    overlays: settings.video.overlays,
    captionSeconds: settings.captions.min_seconds,
    captionFade: settings.captions.fade,
    zoomRamp: settings.zoom.ramp,
    stage: {
      style: settings.stage.style,
      backdrop: settings.stage.backdrop,
      padding: settings.stage.padding,
      captions: settings.stage.captions,
      badges: settings.stage.badges,
      badgesPosition: settings.stage.badges_position,
      badgesSize: settings.stage.badges_size,
      badgesRadius: settings.stage.badges_radius,
      callouts: settings.stage.callouts,
      calloutPosition: settings.stage.callout_position,
      calloutSurface: settings.stage.callout_surface,
      calloutSize: settings.stage.callout_size,
      calloutRadius: settings.stage.callout_radius,
      calloutFade: settings.stage.callout_fade,
      accent: settings.stage.accent,
      titleBarMarkHeight: settings.stage.title_bar_mark_height,
      chapters: settings.stage.chapters,
      title: settings.stage.title,
      cursorIdleSeconds: settings.stage.cursor_idle_seconds,
    },
  };
}

/** Whether a setting shaped a GUI render in `profile`. */
export function guiRenderSettingFor(profile: ProfileName, key: string): boolean {
  return (
    /^video\.(fps|hold_end|overlays)$/.test(key) ||
    /^(captions|zoom)\.(min_seconds|fade|ramp)$/.test(key) ||
    /^stage\.\w+$/.test(key) ||
    key.startsWith(`video.${profile}.`)
  );
}

export interface GuiRenderReceipt {
  kind: 'vidtk.gui-render';
  video: string;
  take: string;
  profile: ProfileName;
  capture: Omit<GuiCapture, 'master'> & { master: string | null };
  /** How the stage drew the take, which `verify` composes it with again. */
  compose: Required<ComposeOptions>;
  encoder_args: string[];
  settings: Record<string, { value: unknown; source: Source }>;
  stream: StreamInfo;
  size: Budget;
  tools: Record<string, string>;
  provenance: Provenance;
}

/** Write the receipt beside a GUI delivery (`demo.mp4` → `demo.mp4.json`) and return it. */
export function writeGuiRenderReceipt(
  takeDir: string,
  videoPath: string,
  profileName: ProfileName,
  captured: GuiCapture,
  encoderArgs: string[],
  compose: Required<ComposeOptions>,
  sources: readonly ResolvedSetting[],
  masterKept: boolean,
): GuiRenderReceipt {
  const { master, ...captureFields } = captured;
  const receiptFile = videoReceiptPath(videoPath);
  const receipt: GuiRenderReceipt = {
    kind: 'vidtk.gui-render',
    video: receiptRelative(receiptFile, videoPath),
    take: receiptRelative(receiptFile, takeDir),
    profile: profileName,
    capture: { ...captureFields, master: masterKept ? receiptRelative(receiptFile, master) : null },
    compose,
    encoder_args: encoderArgs,
    settings: Object.fromEntries(
      sources
        .filter((s) => guiRenderSettingFor(profileName, s.key))
        .map((s) => [s.key, { value: s.value, source: s.source }]),
    ),
    stream: profileName === 'still' ? {} : probe(videoPath),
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
      ffmpeg: programVersion(findProgram('ffmpeg'), ['-version']),
      node: process.version,
    },
    provenance: provenance(receiptFile, null, {
      sources: [],
      outputs: [
        join(takeDir, 'track.jsonl'),
        ...(masterKept && master !== videoPath ? [master] : []),
        videoPath,
      ],
    }),
  };
  writeJsonAtomic(receiptFile, receipt);
  return receipt;
}

/** What a GUI render reads: the settings that shape it, where each came from, and Chrome. */
export interface GuiRenderRequest {
  settings: Pick<Settings, 'video' | 'captions' | 'zoom' | 'stage'>;
  sources: readonly ResolvedSetting[];
  executable?: string;
  onProgress?: (done: number, total: number) => void;
}

/** Render a take's lossless master, with its composite and receipt beside it. */
export async function renderGuiMasterFile(
  takeDir: string,
  masterPath: string,
  request: GuiRenderRequest,
): Promise<{ capture: GuiCapture; receipt: GuiRenderReceipt }> {
  const compose = guiCompose(request.settings);
  const { capture } = await renderGuiMaster(takeDir, masterPath, {
    fps: request.settings.video.fps,
    holdEnd: request.settings.video.hold_end,
    compose,
    ...(request.executable === undefined ? {} : { executable: request.executable }),
    ...(request.onProgress === undefined ? {} : { onProgress: request.onProgress }),
  });
  const receipt = writeGuiRenderReceipt(
    takeDir,
    masterPath,
    'master',
    capture,
    masterArgs(capture.fps),
    compose,
    request.sources,
    true,
  );
  return { capture, receipt };
}

/**
 * Derive a delivery other than the still from a rendered master, with its receipt, which
 * names the master only when it is `kept`.
 */
export async function deliverGui(
  takeDir: string,
  captured: GuiCapture,
  videoPath: string,
  profileName: Exclude<DeliveryName, 'still'>,
  request: GuiRenderRequest,
  kept: boolean,
): Promise<GuiRenderReceipt> {
  const args = await deliver(captured, videoPath, profileName, request.settings.video);
  return writeGuiRenderReceipt(
    takeDir,
    videoPath,
    profileName,
    captured,
    args,
    guiCompose(request.settings),
    request.sources,
    kept,
  );
}

/**
 * The still delivery: the stage draws it once, the window alone on a transparent
 * background (`renderGuiStill`), at `video.still.at` and `video.still.width`.
 */
export async function stillGui(
  takeDir: string,
  file: string,
  request: GuiRenderRequest,
): Promise<GuiRenderReceipt> {
  const compose = guiCompose(request.settings);
  const started = performance.now();
  const { still } = request.settings.video;
  const drawn = await renderGuiStill(takeDir, file, {
    compose,
    at: still.at,
    width: still.width,
    ...(request.executable === undefined ? {} : { executable: request.executable }),
  });
  const captured: GuiCapture = {
    master: '',
    fps: request.settings.video.fps,
    scale: drawn.scale,
    width: drawn.width,
    height: drawn.height,
    frames: 1,
    screenshots: 1,
    take_duration_seconds: drawn.at,
    capture_seconds: Math.round((performance.now() - started) / 100) / 10,
    chromium: drawn.chromium,
    phase_seconds: {},
  };
  return writeGuiRenderReceipt(
    takeDir,
    file,
    'still',
    captured,
    [],
    compose,
    request.sources,
    false,
  );
}
