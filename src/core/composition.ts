/**
 * A GUI take's track as the stage's data (`StageData`, src/core/overlays.ts): which
 * captured frame shows when, the pointer's samples, clicks, shortcut keys, captions,
 * zooms, and chapters. Everything here is read from the track, so the composite can be
 * restyled, or rebuilt at another frame rate, without a new take. From Metabrowser's
 * gui-demo (`core/composition.mjs`).
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type BadgePosition,
  type BadgeSize,
  CALLOUT_POSITIONS,
  CALLOUT_SIZES,
  CALLOUT_SURFACES,
  type CalloutPosition,
  type CalloutSize,
  type CalloutSurface,
  DEFAULT_BADGE_POSITION,
  DEFAULT_BADGE_SIZE,
  DEFAULT_CALLOUT_FADE,
  DEFAULT_CALLOUT_POSITION,
  DEFAULT_CALLOUT_RADIUS,
  DEFAULT_CALLOUT_SIZE,
  DEFAULT_CALLOUT_SURFACE,
  LOOK,
  type Look,
  type Rect,
  type StageBackdrop,
  type StageCallout,
  type StageData,
  type StageFrame,
  type StageStyle,
  type StudioConfig,
} from './overlays.js';
import { spawnSync } from './commands.js';
import { findProgram } from './tools.js';
import { ofKind, readTrack, type RecordOf } from './track.js';

/**
 * How long a caption stays when its scenario does not say: long enough to read a line.
 * The stage and the captions check both read it through `captionMinSeconds`.
 */
export const CAPTION_SECONDS = 2.5;

/**
 * Slack (seconds) when matching unowned input events to a step on tracks written without
 * `input.step`: WebKit quantizes `event.timeStamp` to 1 ms while Node records `step.t` at
 * sub-millisecond precision, so an input dispatched within 1 ms of `step.t` can land
 * slightly before it on the page clock.
 */
export const INPUT_CLOCK_SLACK_S = 0.015;

/** The least time a caption stays on screen: the take's `captions.min_seconds`, or CAPTION_SECONDS. */
export function captionMinSeconds(take: RecordOf<'take'>): number {
  return take.captions?.min_seconds ?? CAPTION_SECONDS;
}

/**
 * The bound on decoding one captured frame: a 2400x1704 JPEG decoded to RGB in 0.12 s on
 * a 10-core Mac at a load average of 20 (gui-demo, 2026-12-01).
 */
const DECODE_FRAME_BOUND_MS = 30_000;

/**
 * The most bytes one decoded frame may take: an 8K frame, 7680x4320 RGB, is 99.5 MB. A
 * frame is decoded at the size its camera wrote, which a take's window and scale predict
 * only to the pixel an engine rounds.
 */
const DECODE_FRAME_MAX_BYTES = 128 * 1024 * 1024;

/** A decoded frame: its size in device pixels and its pixels as packed RGB. */
export interface Picture {
  width: number;
  height: number;
  pixels: Buffer;
}

/** A binary PPM (P6, 8-bit), as ffmpeg's `ppm` encoder writes one; null if it is not one. */
export function parsePpm(data: Buffer): Picture | null {
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(data.subarray(0, 64).toString('latin1'));
  if (header === null) {
    return null;
  }
  const width = Number(header[1]);
  const height = Number(header[2]);
  const pixels = data.subarray(header[0].length);
  return pixels.length === width * height * 3 ? { width, height, pixels } : null;
}

/** A frame file's picture, decoded by ffmpeg at the size the file holds. */
function decode(file: string): Picture {
  const result = spawnSync(
    findProgram('ffmpeg'),
    [
      ...['-loglevel', 'error', '-i', file, '-frames:v', '1'],
      ...['-pix_fmt', 'rgb24', '-c:v', 'ppm', '-f', 'image2pipe', '-'],
    ],
    { maxBuffer: DECODE_FRAME_MAX_BYTES, timeout: DECODE_FRAME_BOUND_MS },
  );
  const picture = result.status === 0 ? parsePpm(result.stdout) : null;
  if (picture === null) {
    const stderr = result.stderr.toString().trim();
    const why =
      stderr !== ''
        ? stderr
        : (result.error?.message ??
          (result.signal === null
            ? `it exited ${String(result.status)} with ${String(result.stdout.length)} bytes that are no picture`
            : `it was stopped by ${result.signal}`));
    throw new Error(`ffmpeg could not decode ${file}: ${why}`);
  }
  return picture;
}

/**
 * The rectangle that bounds every pixel two frames differ in, in window CSS pixels, or
 * null if they do not differ. `scale` is device pixels per CSS pixel.
 */
export function damageBetween(
  before: Buffer,
  after: Buffer,
  width: number,
  height: number,
  scale: number,
): Rect | null {
  const row = width * 3;
  let top = -1;
  let bottom = -1;
  let left = width;
  let right = -1;
  for (let y = 0; y < height; y++) {
    const from = y * row;
    if (before.compare(after, from, from + row, from, from + row) === 0) {
      continue;
    }
    top = top < 0 ? y : top;
    bottom = y;
    let first = from;
    while (before[first] === after[first]) {
      first++;
    }
    let last = from + row - 1;
    while (before[last] === after[last]) {
      last--;
    }
    left = Math.min(left, Math.floor((first - from) / 3));
    right = Math.max(right, Math.floor((last - from) / 3));
  }
  if (top < 0) {
    return null;
  }
  return {
    x: left / scale,
    y: top / scale,
    w: (right - left + 1) / scale,
    h: (bottom - top + 1) / scale,
  };
}

/** Stage styling options forwarded from settings (`stage.*`). */
export interface StageComposeOptions {
  style: StageStyle;
  backdrop: StageBackdrop;
  padding: number;
  captions: boolean | null;
  badges: boolean | null;
  badgesPosition?: BadgePosition;
  badgesSize?: BadgeSize;
  badgesRadius?: number | null;
  callouts?: boolean | null;
  calloutPosition?: CalloutPosition;
  calloutSurface?: CalloutSurface;
  calloutSize?: CalloutSize;
  calloutRadius?: number;
  calloutFade?: number;
  accent?: string | null;
  titleBarMarkHeight?: number | undefined;
  chapters: boolean | null;
  title: boolean | null;
  cursorIdleSeconds: number | null;
}

/** How a render restyles a take; each is the take's own, or the default, when unset. */
export interface ComposeOptions {
  /** Draw the text overlays, whichever the take was filmed with. */
  overlays?: boolean;
  /** The least time a caption stays (`captions.min_seconds`). */
  captionSeconds?: number;
  /** A caption's fade in and out, seconds (`captions.fade`). */
  captionFade?: number;
  /** How long a zoom takes to arrive and leave, seconds (`zoom.ramp`). */
  zoomRamp?: number;
  /** Studio presentation and selective overlay controls (`stage.*`). */
  stage?: StageComposeOptions;
}

export function composeStage(takeDir: string, options: ComposeOptions = {}): StageData {
  const records = readTrack(join(takeDir, 'track.jsonl'));
  const take = ofKind(records, 'take')[0];
  const end = ofKind(records, 'end')[0];
  if (take === undefined || end === undefined) {
    throw new Error(`${takeDir}: the track has no take or no end record`);
  }
  const look: Look = {
    ...LOOK,
    caption: { fade: options.captionFade ?? LOOK.caption.fade },
    zoom: { ramp: options.zoomRamp ?? LOOK.zoom.ramp },
  };
  const duration = end.t;
  const steps = ofKind(records, 'step');
  const begins = steps.filter((step) => step.phase === 'begin');
  const ends = steps.filter((step) => step.phase === 'end');
  const stepEnd = (step: number): number =>
    ends.find((record) => record.step === step)?.t ?? duration;

  // A frame captured before the take's clock started shows from its start. A frame whose
  // picture is the frame before's would be an event that changes nothing, so it is left
  // out. A frame's picture is its decoded pixels' hash where the camera recorded one
  // (`pruneRepeatedFrames`, src/core/frames.ts), and its bytes' otherwise.
  const frames: StageFrame[] = [];
  /** Each frame's hash, beside `frames`. */
  const hashes: string[] = [];
  let lastHash = '';
  for (const frame of ofKind(records, 'frame')) {
    const file = join('frames', frame.file);
    const hash =
      frame.picture ??
      frame.sha256 ??
      createHash('sha256')
        .update(readFileSync(join(takeDir, file)))
        .digest('hex');
    if (hash === lastHash) {
      continue;
    }
    lastHash = hash;
    const t = Math.max(frame.t, 0);
    if (frames.at(-1)?.t === t) {
      frames.pop();
      hashes.pop();
    }
    frames.push({ t, file });
    hashes.push(hash);
  }
  // A frame whose picture an earlier frame already had draws that earlier picture: a caret
  // that blinks off and on again sends frames 1, 2, and 3 with 3 equal to 1. An output
  // frame that steps from 1 straight to 3 then changes nothing, so the picture's identity
  // is the first frame with that picture (`content`), not the frame's own index.
  const firstWith = new Map<string, number>();
  for (const [index, frame] of frames.entries()) {
    const hash = hashes[index]!;
    if (!firstWith.has(hash)) {
      firstWith.set(hash, index);
    }
    frame.content = firstWith.get(hash)!;
  }

  const inputs = ofKind(records, 'input');
  const pointer = inputs.flatMap((input) =>
    input.x !== undefined && input.y !== undefined && input.type !== 'wheel'
      ? [{ t: input.t, x: input.x, y: input.y, cursor: input.cursor ?? 'default' }]
      : [],
  );
  const clicks = inputs.flatMap((input) =>
    input.type === 'mousedown' && input.x !== undefined && input.y !== undefined
      ? [{ t: input.t, x: input.x, y: input.y }]
      : [],
  );
  // A badge for each shortcut a `key` step presses, at the moment the page saw the key go
  // down. Held key steps also carry `until` so the badge stays lit until the key goes up.
  // Typed text shows in the field it is typed into and gets none.
  // Match by explicit `input.step` ownership first (immune to WebKit's 1 ms `timeStamp`
  // quantization); fall back to `step.t` with small clock slack for older tracks.
  const claimedDowns = new Set<RecordOf<'input'>>();
  const keys = begins
    .filter((step) => step.verb === 'key')
    .flatMap((step) => {
      const endT = stepEnd(step.step);
      const owned = inputs.filter((input) => input.step === step.step);
      const down =
        owned.find((input) => input.type === 'keydown') ??
        inputs.find(
          (input) =>
            input.step === undefined &&
            !claimedDowns.has(input) &&
            input.type === 'keydown' &&
            input.t >= step.t &&
            input.t <= endT,
        ) ??
        inputs.find(
          (input) =>
            input.step === undefined &&
            !claimedDowns.has(input) &&
            input.type === 'keydown' &&
            input.t >= step.t - INPUT_CLOCK_SLACK_S &&
            input.t < step.t,
        );
      if (down === undefined) {
        return [];
      }
      claimedDowns.add(down);
      const up =
        owned.find((input) => input.type === 'keyup' && input.t >= down.t) ??
        inputs.find(
          (input) =>
            input.step === undefined &&
            input.type === 'keyup' &&
            input.t >= down.t &&
            input.t <= endT,
        );
      const held = up !== undefined && (step.held_seconds !== undefined || up.t - down.t >= 0.15);
      return [{ t: down.t, ...(held ? { until: up.t } : {}), label: String(step.argument) }];
    });

  // A caption stays until its step ends, and at least long enough to read, but gives way
  // to the next caption and to the end of the take.
  const minSeconds = options.captionSeconds ?? captionMinSeconds(take);
  const captionRecords = ofKind(records, 'caption');
  const captions = captionRecords.map((caption, index) => {
    const next = captionRecords[index + 1]?.t ?? duration;
    const t1 = Math.min(Math.max(stepEnd(caption.step), caption.t + minSeconds), next, duration);
    return { t0: caption.t, t1, text: caption.text };
  });

  // A callout runs for `seconds`, across steps until `callout: out` / replacement when
  // `persist: true`, or until its step ends by default. An explicit `callout: out` begins
  // fading out at the `out` record's time; another callout replaces it cleanly at `next.t`.
  const stageOpt = options.stage;
  const defaultCalloutPosition = stageOpt?.calloutPosition ?? DEFAULT_CALLOUT_POSITION;
  const defaultCalloutSurface = stageOpt?.calloutSurface ?? DEFAULT_CALLOUT_SURFACE;
  const defaultCalloutSize = stageOpt?.calloutSize ?? DEFAULT_CALLOUT_SIZE;
  const defaultCalloutRadius = stageOpt?.calloutRadius ?? DEFAULT_CALLOUT_RADIUS;
  const defaultCalloutFade = stageOpt?.calloutFade ?? DEFAULT_CALLOUT_FADE;
  const calloutRecords = ofKind(records, 'callout');
  const callouts: StageCallout[] = calloutRecords.flatMap((record, index) => {
    if (record.out === true) {
      return [];
    }
    const fadeBase = record.fade ?? defaultCalloutFade;
    const fadeIn = record.fade_in ?? fadeBase;
    const fadeOut = record.fade_out ?? fadeBase;
    const next = calloutRecords[index + 1];
    const nextReplacement = calloutRecords
      .slice(index + 1)
      .find((candidate) => candidate.out !== true)?.t;
    const nextCap =
      next === undefined
        ? duration
        : next.out === true
          ? Math.min(next.t + fadeOut, nextReplacement ?? duration, duration)
          : next.t;
    const naturalEnd =
      record.seconds !== undefined
        ? record.t + record.seconds
        : record.persist === true
          ? duration
          : stepEnd(record.step);
    const t1 = Math.min(naturalEnd, nextCap, duration);
    if (t1 <= record.t) {
      return [];
    }
    const position = (CALLOUT_POSITIONS as readonly string[]).includes(record.position ?? '')
      ? (record.position as CalloutPosition)
      : defaultCalloutPosition;
    const surface = (CALLOUT_SURFACES as readonly string[]).includes(record.surface ?? '')
      ? (record.surface as CalloutSurface)
      : defaultCalloutSurface;
    const size = (CALLOUT_SIZES as readonly string[]).includes(record.size ?? '')
      ? (record.size as CalloutSize)
      : defaultCalloutSize;
    const radius = record.radius ?? defaultCalloutRadius;
    return [
      {
        t0: record.t,
        t1,
        ...(record.image === undefined ? {} : { image: join('frames', record.image) }),
        ...(record.image_height === undefined ? {} : { imageHeight: record.image_height }),
        ...(record.eyebrow === undefined ? {} : { eyebrow: record.eyebrow }),
        ...(record.wordmark === undefined ? {} : { wordmark: record.wordmark }),
        ...(record.title === undefined ? {} : { title: record.title }),
        ...(record.body === undefined ? {} : { body: record.body }),
        position,
        surface,
        size,
        ...(radius === DEFAULT_CALLOUT_RADIUS ? {} : { radius }),
        fadeIn,
        fadeOut,
      },
    ];
  });

  // A zoom lasts from its record to the next `zoom: out`, or to where the take's last
  // frames leave it room to ease out.
  const zoomRecords = ofKind(records, 'zoom');
  const zooms = zoomRecords.flatMap((zoom, index) => {
    if (zoom.out === true || zoom.rect === undefined || zoom.scale === undefined) {
      return [];
    }
    const t1 = zoomRecords[index + 1]?.t ?? duration - look.zoom.ramp;
    return [{ t0: zoom.t, t1, rect: zoom.rect, scale: zoom.scale }];
  });

  // Under a zoom, a captured frame changes the picture only if it changed something in
  // view, so each frame that arrives while a zoom is on gets its damage: what differs from
  // the frame before, by ffmpeg's decoding of the two.
  const zoomed = (t: number): boolean =>
    zooms.some((zoom) => t >= zoom.t0 && t <= zoom.t1 + look.zoom.ramp);
  let decoded: { index: number; picture: Picture } | null = null;
  for (const [index, frame] of frames.entries()) {
    if (index === 0 || !zoomed(frame.t)) {
      continue;
    }
    const previous = frames[index - 1]!.file;
    const before = decoded?.index === index - 1 ? decoded.picture : decode(join(takeDir, previous));
    const after = decode(join(takeDir, frame.file));
    if (before.width !== after.width || before.height !== after.height) {
      throw new Error(
        `${previous} and ${frame.file} differ in size ` +
          `(${String(before.width)}x${String(before.height)} and ` +
          `${String(after.width)}x${String(after.height)}): the window changed size during the take`,
      );
    }
    const damage = damageBetween(
      before.pixels,
      after.pixels,
      after.width,
      after.height,
      take.window.scale,
    );
    // Two files that differ and decode alike change nothing anywhere.
    frame.damage = damage ?? { x: 0, y: 0, w: 0, h: 0 };
    decoded = { index, picture: after };
  }

  // The window's frame, when the camera filmed it: its title-bar stills, each from when it
  // was drawn, the first from the take's start.
  const bars = ofKind(records, 'title_bar');
  const firstBar = bars[0];
  const windowFrame =
    firstBar === undefined
      ? {}
      : {
          windowFrame: {
            top: firstBar.top,
            bars: bars.map((bar, index) => ({
              t: index === 0 ? 0 : Math.max(bar.t, 0),
              file: join('frames', bar.file),
            })),
            ...(take.title_bar_mark === undefined
              ? {}
              : {
                  mark: {
                    file: join('frames', take.title_bar_mark.file),
                    height: stageOpt?.titleBarMarkHeight ?? take.title_bar_mark.height,
                  },
                }),
          },
        };

  // Only attach `studio` when studio presentation or a selective overlay/idle override is
  // active, so default classic StageData stays unchanged.
  const needsStudio =
    stageOpt !== undefined &&
    (stageOpt.style === 'studio' ||
      stageOpt.captions !== null ||
      stageOpt.badges !== null ||
      (stageOpt.badgesPosition !== undefined &&
        stageOpt.badgesPosition !== DEFAULT_BADGE_POSITION) ||
      (stageOpt.badgesSize !== undefined && stageOpt.badgesSize !== DEFAULT_BADGE_SIZE) ||
      (stageOpt.badgesRadius !== undefined && stageOpt.badgesRadius !== null) ||
      (stageOpt.callouts !== undefined && stageOpt.callouts !== null) ||
      (stageOpt.calloutPosition !== undefined &&
        stageOpt.calloutPosition !== DEFAULT_CALLOUT_POSITION) ||
      (stageOpt.calloutSurface !== undefined &&
        stageOpt.calloutSurface !== DEFAULT_CALLOUT_SURFACE) ||
      (stageOpt.calloutSize !== undefined && stageOpt.calloutSize !== DEFAULT_CALLOUT_SIZE) ||
      (stageOpt.calloutRadius !== undefined && stageOpt.calloutRadius !== DEFAULT_CALLOUT_RADIUS) ||
      (stageOpt.calloutFade !== undefined && stageOpt.calloutFade !== DEFAULT_CALLOUT_FADE) ||
      (stageOpt.accent !== undefined && stageOpt.accent !== null) ||
      stageOpt.chapters !== null ||
      stageOpt.title !== null ||
      stageOpt.cursorIdleSeconds !== null);
  const keydownTimes = inputs.filter((input) => input.type === 'keydown').map((input) => input.t);
  const { titleBarMarkHeight: _titleBarMarkHeight, ...studioFields } = stageOpt ?? {};
  const studio: { studio: StudioConfig } | Record<string, never> = needsStudio
    ? {
        studio: {
          ...(studioFields as StageComposeOptions),
          ...(keydownTimes.length > 0 ? { keydownTimes } : {}),
        },
      }
    : {};

  return {
    ...windowFrame,
    ...studio,
    ...(callouts.length > 0 ? { callouts } : {}),
    title: take.title,
    // A take made before `overlays` was recorded drew them.
    overlays: options.overlays ?? take.overlays !== false,
    window: { width: take.window.width, height: take.window.height, scale: take.window.scale },
    duration,
    frames,
    pointer,
    clicks,
    keys,
    captions,
    zooms,
    chapters: ofKind(records, 'chapter').map((chapter) => ({ t: chapter.t, title: chapter.title })),
    // A target is in play from when it is located until the next step begins: a key step
    // after a click has nothing on screen a caption must keep clear of.
    targets: ofKind(records, 'target').map((target) => ({
      t: target.t,
      t1: begins.find((step) => step.step > target.step)?.t ?? duration,
      step: target.step,
      name: target.name,
      rect: target.rect,
    })),
    look,
  };
}
