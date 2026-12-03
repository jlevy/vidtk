/**
 * A camera's capture profile, from takes of the calibration stage (`stage/calibrate.html`):
 * what each captured frame says about itself (src/measure/barcode.ts), compared with what
 * the page says it drew (`window.vidtkCalibration.snapshot()`), and what the frame
 * analysers (src/measure/analyse.ts) find of the defects the page injected on cue.
 *
 * Per run (one take), on the take's clock:
 *
 * - **Refresh**: the page's own rAF interval during holds, and the interval its barcode's
 *   time row shows between consecutive captured frames.
 * - **Delivery**: of the frames the page drew between the first and last it was filmed
 *   showing, how many the camera delivered; during *holds* (the driver asleep in a step's
 *   hold, between the scans the take makes as the hold starts and ends) and at *step
 *   boundaries* (everything else: the input, its wait, the scans) separately, since a
 *   camera that misses frames while the driver works says nothing about the app.
 *   Frames are ordered by the id their barcode shows, never by arrival.
 * - **Repeated** frames (one page frame filmed twice) and **partial** ones (unreadable: a
 *   grey or split barcode cell, a split or blended colour bar).
 * - **Timestamp error**: each frame's capture time minus the rAF time of the page frame it
 *   shows.
 * - **Input to first frame**: from the page's marker frame for an input to the first
 *   captured frame showing that marker.
 * - **Fidelity**: the barcode's readability and luma margin, the colour bar's distance.
 * - **Controls**: whether the analysers found each injected hitch (as a stall in the lanes
 *   of constant motion), the layout shift (as a change in the shift row, its distance the
 *   changed box's width less the block's), and the one-frame flash, in the step that cued
 *   it, at the frame that showed it, with the size the page logged. A control the camera
 *   did not film cleanly is reported so, not as a miss of the analyser's.
 * - **Overhead**: the page's rAF intervals during holds with the camera on, and with none.
 * - **Load**: the take's machine stamp.
 *
 * A profile aggregates its runs: each measure's median and its spread over the runs (its
 * noise floor), the resolution `vidtk audit --calibration` reports metrics against, and a
 * verdict. Pure: no file is read and no program run.
 */

import { z } from 'zod';
import { ofKind, type TrackRecord } from '../core/track.js';
import {
  analyseFrames,
  type Box,
  CHANGE_DELTA,
  DEFAULT_PARAMETERS,
  DROP_WINDOW_MS,
  type FrameSequence,
  type MeasureParameters,
  type StepWindow,
} from './analyse.js';
import { CalibrationConstantsSchema, type FrameRead, type MarkerState } from './barcode.js';
import { stepWindows } from './take.js';

/** The version of `calibration.json`; a reader refuses any other. */
export const CALIBRATION_VERSION = 1;

/** The file `vidtk calibrate` writes. */
export const CALIBRATION_FILE = 'calibration.json';

/**
 * Image pixels a CSS pixel the frames are read at: a quarter, so a barcode cell is 4
 * pixels and the analysis grid's cell (`CELL_CSS_PX`, 4 CSS px) is one pixel. The page's
 * barcode and colour bar read every JPEG q90 frame at a quarter with their full margins
 * (src/measure/barcode.ts), and reading a fifth of the pixels of a half decodes faster.
 */
export const ANALYSIS_SCALE = 0.25;

/**
 * The verdict's floor for delivery during holds: a run whose camera delivered fewer of
 * the page's frames than this, while the driver slept, fails. Set from the profiles in
 * docs/project/research/research-2026-12-02-capture-calibration.md: Chrome's screencast
 * delivered 96.8 to 99.9% during holds in six runs at load average 9.9 to 15.7 on 10 cores
 * (an M-series Mac); when the calibration page was written, the same Mac's screencast
 * delivered 92 to 98% at load average 8 to 19, and 76% once at 19, where a run's numbers
 * no longer describe the app. A Linux CI runner is still to be measured.
 */
export const DELIVERED_FLOOR_PCT = 90;

/**
 * The verdict's floor for readable frames: a run with fewer fails, since a camera that
 * tears or blends frames cannot be counted. Every frame of every measured run read.
 */
export const READABLE_FLOOR_PCT = 99;

/**
 * How far a control may be from where the page put it, in analysis cells (`CELL_CSS_PX`
 * CSS px each), for the shift's distance and the flash's box: one cell at each edge,
 * where a change's box can gain or lose a cell to JPEG ringing.
 */
export const CONTROL_CELLS = 2;

/**
 * How close an analyser's time for a change must be to a frame's to name that frame: the
 * analysers round times to 0.1 ms, so a sum of two of them can be off by a little more
 * than 0.05 ms, and the screencast delivered no two frames closer than 1 ms apart except
 * a hitch's bunched pair, which no control names.
 */
export const SAME_FRAME_MS = 1;

/**
 * Expected frame intervals either side of a hitch that its window spans, so the window
 * holds two frames before the stall and two after: the analysers judge a stall inside a
 * run of changes, which needs a frame on each side.
 */
export const HITCH_MARGIN_FRAMES = 2.5;

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

/** The page's snapshot, the fields this module reads. */
export const SnapshotSchema = z.looseObject({
  version: z.literal(1),
  constants: CalibrationConstantsSchema,
  geometry: z.looseObject({
    viewport: z.looseObject({ w: z.number(), h: z.number() }),
    lanes: z.array(Rect.extend({ name: z.string() })),
    stage: Rect,
  }),
  time_origin_ms: z.number(),
  frame_count: z.number().int(),
  frames: z.object({
    first_id: z.number().int(),
    t: z.array(z.number()),
    work: z.array(z.number()),
  }),
  cues: z.array(
    z.looseObject({
      name: z.string(),
      start_frame: z.number().int().nullable().optional(),
      end_frame: z.number().int().nullable().optional(),
      rejected: z.string().optional(),
      /** A transition's frames: each one's progress, and the edge's place for a slide or wipe. */
      drawn: z
        .array(z.looseObject({ frame: z.number().int(), px: z.number().nullable() }))
        .optional(),
    }),
  ),
  defects: z.array(
    z.discriminatedUnion('kind', [
      z.looseObject({
        kind: z.literal('hitch'),
        frames: z.number().int(),
        frame: z.number().int(),
        interval_ms: z.number(),
        observed_gap_ms: z.number().nullable(),
      }),
      z.looseObject({
        kind: z.literal('shift'),
        frame: z.number().int(),
        dx: z.number(),
        before: Rect,
        after: Rect,
      }),
      z.looseObject({ kind: z.literal('flash'), frame: z.number().int() }),
    ]),
  ),
  inputs: z.array(
    z.looseObject({
      type: z.string(),
      t: z.number(),
      key: z.string().optional(),
      marker_frame: z.number().int().nullable(),
      marker_t: z.number().nullable(),
    }),
  ),
  errors: z.array(z.unknown()),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

/** One captured frame, read. */
export interface DecodedFrame {
  /** When the camera says it was drawn, on the take's clock, in milliseconds. */
  t_ms: number;
  /** The camera's number for it: its place in the order frames arrived. */
  index: number | null;
  /** The page frame it shows, or null when its frame row did not read. */
  id: number | null;
  /** Null when every part read and agreed with the page's log; else what did not. */
  unreadable: string | null;
  marker: MarkerState | null;
  /** The smallest luma margin of its barcode, and its colour bar's distance. */
  margin: number | null;
  bar_distance: number | null;
}

/** Medians and tails, rounded to 0.1. */
export interface Stats {
  n: number;
  median: number | null;
  p95: number | null;
  max: number | null;
}

/** How a camera delivered the page's frames over one kind of time. */
export interface Delivery {
  seconds: number;
  page_frames: number;
  captured: number;
  dropped: number;
  delivered_pct: number;
  delivered_fps: number;
  /** The longest run of consecutive page frames the camera missed. */
  longest_miss: number;
  /** The percentage dropped in the worst `DROP_WINDOW_MS` of it. */
  worst_window_dropped_pct: number;
  /** Milliseconds of missed frames per second (Apple's hitch ratio), the camera's own. */
  hitch_ms_per_s: number;
  repeated: number;
  partial: number;
}

export interface InputLatency {
  type: string;
  key: string | null;
  marker_frame: number | null;
  /** The input to the frame that first drew its marker, on the page's clock. */
  input_to_marker_ms: number | null;
  /** The marker frame's rAF time to the first captured frame showing the marker. */
  marker_to_capture_ms: number | null;
  /** Page frames after the marker frame that first captured frame came. */
  frames_late: number | null;
  /** Whether its marker frame was a hitch's, which the page held back: left out of the stats. */
  blocked: boolean;
}

export type ControlKind = 'hitch' | 'shift' | 'flash';

/** A positive control: an injected defect, and what the analysers found of it. */
export interface Control {
  kind: ControlKind;
  cue: string;
  /** The step whose wait named the cue, from 0; null when no step did. */
  step: number | null;
  /** The page frame the defect began at. */
  frame: number;
  /** Whether the camera filmed the frames that show it: the frame before, it, and the frame after. */
  filmed: boolean;
  found: boolean;
  /** The defect's size as the page made it, and as the analysers measured it. */
  expected: number;
  measured: number | null;
  /**
   * The size the camera's frames show by their barcodes, independent of the analysers: for
   * a hitch, the missed frames over the whole display-change gap from the frame before it
   * to the frame after it; null for other controls, or when the camera missed a frame there.
   */
  camera_measured?: number | null;
  /** What the size counts: missed frames for a hitch, CSS px for a shift, frames for a flash. */
  unit: 'frames' | 'px';
  note: string;
}

/** A transition's first change and settle against the frames the page drew them in. */
export interface TransitionTiming {
  cue: string;
  step: number | null;
  /**
   * The analysers' first change and settle in the stage, less the capture of the first and
   * last frames the page drew that visibly moved.
   */
  first_change_error_ms: number | null;
  settle_error_ms: number | null;
}

export interface Overhead {
  /** The page's rAF intervals during holds, with the camera filming and with none. */
  camera_on: Stats & { late_pct: number; work_median_ms: number | null };
  camera_off: Stats & { late_pct: number; work_median_ms: number | null };
}

export interface RunProfile {
  run: number;
  frames: { captured: number; readable: number; page_frames: number };
  refresh: { page_interval_ms: Stats; barcode_interval_ms: number | null; hz: number | null };
  holds: Delivery;
  boundaries: Delivery;
  timestamp_error_ms: Stats;
  /** Adjacent frames, in the take's time order, whose camera numbers or page ids go backwards. */
  out_of_order: { arrival: number; page: number };
  inputs: InputLatency[];
  input_to_first_frame_ms: Stats;
  fidelity: {
    readable_pct: number;
    min_luma_margin: number | null;
    worst_bar_distance: number | null;
  };
  controls: Control[];
  transitions: TransitionTiming[];
  overhead: Overhead | null;
  /** Errors the page logged while drawing. */
  page_errors: number;
  load: { platform: string; cpus: number; loadavg: number[] } | null;
}

/** The track records a run reads, and the page's snapshot of the take. */
export interface RunInput {
  run: number;
  snapshot: Snapshot;
  records: readonly TrackRecord[];
  /** Each frame of the track, in its order, read. */
  decoded: readonly DecodedFrame[];
  /** The same frames as analysis cells, for the analysers; null to skip the controls. */
  sequence: FrameSequence | null;
  /** The camera-off take of the same run, when one was filmed. */
  off: { snapshot: Snapshot; records: readonly TrackRecord[] } | null;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

/** The value at a quantile by nearest rank, as the analysers take their 95th percentile. */
function quantile(sorted: readonly number[], q: number): number | null {
  return sorted.length === 0 ? null : sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)]!;
}

export function stats(values: readonly number[]): Stats {
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number): number | null => {
    const value = quantile(sorted, q);
    return value === null ? null : round1(value);
  };
  return {
    n: sorted.length,
    median: at(0.5),
    p95: at(0.95),
    max: sorted.length === 0 ? null : round1(sorted.at(-1)!),
  };
}

/** The page frame a frame row's value names: the logged id with that value, or null. */
export function unwrapId(value: number, bits: number, snapshot: Snapshot): number | null {
  const modulus = 2 ** bits;
  const first = snapshot.frames.first_id;
  const id = first + ((((value - first) % modulus) + modulus) % modulus);
  return id < snapshot.frame_count ? id : null;
}

/** What one captured frame says, checked against the page's log. */
export function decodeFrame(
  read: FrameRead,
  frame: { t_ms: number; index: number | null },
  snapshot: Snapshot,
): DecodedFrame {
  const { constants } = snapshot;
  const rows = constants.barcode.rows;
  const id = read.frame.ok ? unwrapId(read.frame.value, rows.frame.bits, snapshot) : null;
  const logged = id === null ? undefined : snapshot.frames.t[id - snapshot.frames.first_id];
  let unreadable: string | null = null;
  if (!read.frame.ok) {
    unreadable = `frame row: ${read.frame.why}`;
  } else if (id === null || logged === undefined) {
    unreadable = 'frame row: an id the page did not log';
  } else if (!read.time.ok) {
    unreadable = `time row: ${read.time.why}`;
  } else if (read.time.value !== Math.round(logged / rows.time.unitMs) % 2 ** rows.time.bits) {
    unreadable = 'time row: not the logged time';
  } else if (!read.bar.ok) {
    unreadable = `colour bar: ${read.bar.why}`;
  } else if (read.bar.index !== id % constants.bar.colours.length) {
    unreadable = "colour bar: not the frame's colour";
  }
  const margins = [read.frame.margin, read.time.margin].filter((m): m is number => m !== null);
  return {
    t_ms: frame.t_ms,
    index: frame.index,
    id,
    unreadable,
    marker: read.marker,
    margin: margins.length === 0 ? null : round1(Math.min(...margins)),
    bar_distance: read.bar.distance === null ? null : round1(read.bar.distance),
  };
}

/** The take's start on the page clock, from its first record. */
function epochOf(records: readonly TrackRecord[]): number {
  const take = records.find((record) => record.kind === 'take') as
    { clock?: { epoch_ms?: unknown } | null } | undefined;
  const epoch = take?.clock?.epoch_ms;
  if (typeof epoch !== 'number') {
    throw new Error('the take records no clock epoch, so its frames cannot be placed');
  }
  return epoch;
}

/** The holds of a take, on its clock: from the scan as each hold starts to the scan as it ends. */
export function holdsOf(records: readonly TrackRecord[]): [number, number][] {
  const texts = ofKind(records, 'text');
  const holds: [number, number][] = [];
  for (const start of texts.filter((text) => text.when === 'after-wait')) {
    const end = texts.find((text) => text.step === start.step && text.when === 'after-hold');
    if (end !== undefined && end.t > start.t) {
      holds.push([start.t * 1000, end.t * 1000]);
    }
  }
  return holds;
}

/** The page's frames as rAF times on the take's clock, by id. */
function pageClock(snapshot: Snapshot, epoch: number): (id: number) => number | null {
  return (id) => {
    const t = snapshot.frames.t[id - snapshot.frames.first_id];
    return t === undefined ? null : snapshot.time_origin_ms + t - epoch;
  };
}

/** The worst window's dropped percentage over runs of slots, each slot a page frame filmed or not. */
function worstWindow(segments: readonly boolean[][], windowSlots: number): number {
  let worst = 0;
  for (const slots of segments) {
    if (slots.length === 0) {
      continue;
    }
    const size = Math.min(windowSlots, slots.length);
    let dropped = slots.slice(0, size).filter((slot) => !slot).length;
    worst = Math.max(worst, dropped / size);
    for (let end = size; end < slots.length; end++) {
      dropped += (slots[end] ? 0 : 1) - (slots[end - size] ? 0 : 1);
      worst = Math.max(worst, dropped / size);
    }
  }
  return round1(100 * worst);
}

/** The rAF intervals between consecutive logged frames whose times both fall in `spans`. */
function holdIntervals(
  snapshot: Snapshot,
  epoch: number,
  spans: readonly [number, number][],
  interval: number,
): Overhead['camera_on'] {
  const at = pageClock(snapshot, epoch);
  const inSpan = (t: number | null): boolean =>
    t !== null && spans.some(([from, to]) => t >= from && t <= to);
  const deltas: number[] = [];
  const work: number[] = [];
  const first = snapshot.frames.first_id;
  for (let id = first + 1; id < first + snapshot.frames.t.length; id++) {
    const t = at(id);
    if (inSpan(at(id - 1)) && inSpan(t)) {
      deltas.push(t! - at(id - 1)!);
      work.push(snapshot.frames.work[id - first] ?? 0);
    }
  }
  return {
    ...stats(deltas),
    late_pct:
      deltas.length === 0
        ? 0
        : round1((100 * deltas.filter((d) => d > 1.5 * interval).length) / deltas.length),
    work_median_ms: stats(work).median,
  };
}

/** The step whose wait names `cue` (`done(<cue>)`), from its begin record. */
function cueStep(records: readonly TrackRecord[], cue: string): number | null {
  const begin = ofKind(records, 'step').find(
    (record) => record.phase === 'begin' && (record as { wait?: unknown }).wait === `done(${cue})`,
  );
  return begin?.step ?? null;
}

/**
 * The box, in CSS px, of the cells in `region` that changed by more than the analysers'
 * `CHANGE_DELTA` from frame `before` to frame `after` of `sequence`, or null.
 */
export function changedBox(
  sequence: FrameSequence,
  before: number,
  after: number,
  region: Box,
): Box | null {
  const { width, height, cell_css: cell } = sequence;
  const a = sequence.frames[before]!.luma;
  const b = sequence.frames[after]!.luma;
  const x0 = Math.max(0, Math.floor(region.x / cell));
  const y0 = Math.max(0, Math.floor(region.y / cell));
  const x1 = Math.min(width, Math.ceil((region.x + region.w) / cell));
  const y1 = Math.min(height, Math.ceil((region.y + region.h) / cell));
  let left = x1;
  let top = y1;
  let right = x0;
  let bottom = y0;
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      if (Math.abs(a[y * width + x]! - b[y * width + x]!) > CHANGE_DELTA) {
        left = Math.min(left, x);
        top = Math.min(top, y);
        right = Math.max(right, x + 1);
        bottom = Math.max(bottom, y + 1);
      }
    }
  }
  return right <= left
    ? null
    : { x: left * cell, y: top * cell, w: (right - left) * cell, h: (bottom - top) * cell };
}

const bound = (boxes: readonly Box[]): Box => {
  const x0 = Math.min(...boxes.map((b) => b.x));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** Profile one run. */
export function profileRun(
  input: RunInput,
  parameters: MeasureParameters = DEFAULT_PARAMETERS,
): RunProfile {
  const { snapshot, records, decoded } = input;
  const epoch = epochOf(records);
  const rafAt = pageClock(snapshot, epoch);
  const holds = holdsOf(records);
  const inHold = (t: number): boolean => holds.some(([from, to]) => t >= from && t <= to);

  const readable = decoded.filter((frame) => frame.unreadable === null && frame.id !== null);
  const byId = new Map<number, DecodedFrame>();
  for (const frame of [...readable].sort((a, b) => a.id! - b.id! || a.t_ms - b.t_ms)) {
    if (!byId.has(frame.id!)) {
      byId.set(frame.id!, frame);
    }
  }
  const ids = [...byId.keys()].sort((a, b) => a - b);
  const firstId = ids[0] ?? 0;
  const lastId = ids.at(-1) ?? -1;

  // Refresh: the page's own intervals during holds, and the barcode's between filmed neighbours.
  const pageDeltas: number[] = [];
  for (let id = firstId + 1; id <= lastId; id++) {
    const a = rafAt(id - 1);
    const b = rafAt(id);
    if (a !== null && b !== null && inHold(a) && inHold(b)) {
      pageDeltas.push(b - a);
    }
  }
  const barcodeDeltas = ids
    .filter((id) => byId.has(id - 1))
    .map((id) => rafAt(id)! - rafAt(id - 1)!)
    .filter((delta) => Number.isFinite(delta));
  const pageInterval = stats(pageDeltas);
  const barcodeMedian = stats(barcodeDeltas).median;
  const interval = barcodeMedian ?? pageInterval.median ?? parameters.expected_interval_ms;

  // Timestamp error, and the median used to place a frame that did not read. A hitch's
  // first frame is drawn at its rAF time but reaches the compositor only when the block
  // ends, so its capture says how long the page blocked, not how late the camera was.
  const blocked = new Set(
    snapshot.defects.filter((defect) => defect.kind === 'hitch').map((defect) => defect.frame),
  );
  const errors = readable
    .filter((frame) => !blocked.has(frame.id!))
    .map((frame) => frame.t_ms - rafAt(frame.id!)!);
  const timestampError = stats(errors);
  const lag = timestampError.median ?? 0;

  // Delivery over holds and boundaries, by page frame.
  const delivery = (hold: boolean): Delivery => {
    const segments: boolean[][] = [];
    let current: boolean[] | null = null;
    let pageFrames = 0;
    let captured = 0;
    let longest = 0;
    let missRun = 0;
    for (let id = firstId; id <= lastId; id++) {
      const t = rafAt(id);
      if (t === null || inHold(t) !== hold) {
        current = null;
        continue;
      }
      if (current === null) {
        current = [];
        segments.push(current);
      }
      const filmed = byId.has(id);
      current.push(filmed);
      pageFrames += 1;
      captured += filmed ? 1 : 0;
      missRun = filmed ? 0 : missRun + 1;
      longest = Math.max(longest, missRun);
    }
    const spanMs = (from: number, to: number): number => {
      if (hold) {
        return holds.reduce(
          (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
          0,
        );
      }
      const inside = holds.reduce(
        (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
        0,
      );
      return to - from - inside;
    };
    const from = rafAt(firstId) ?? 0;
    const to = rafAt(lastId) ?? 0;
    const seconds = Math.max(0, spanMs(from, to)) / 1000;
    const dropped = pageFrames - captured;
    // A frame filmed twice, whether the take pruned the repeat (a gap in the camera's
    // numbers, taken in their own order) or kept it (its id read twice), counts where it
    // was filmed.
    let repeated = 0;
    const seen = new Set<number>();
    const placeOf = (frame: DecodedFrame): number =>
      frame.id === null ? frame.t_ms - lag : (rafAt(frame.id) ?? frame.t_ms - lag);
    const numbered = decoded
      .filter((frame) => frame.index !== null)
      .sort((a, b) => a.index! - b.index!);
    numbered.forEach((frame, i) => {
      const before = numbered[i - 1];
      if (before !== undefined && inHold(placeOf(frame)) === hold) {
        repeated += frame.index! - before.index! - 1;
      }
    });
    for (const frame of decoded) {
      if (frame.unreadable === null && frame.id !== null && inHold(placeOf(frame)) === hold) {
        repeated += seen.has(frame.id) ? 1 : 0;
      }
      if (frame.id !== null) {
        seen.add(frame.id);
      }
    }
    const partial = decoded.filter(
      (frame) => frame.unreadable !== null && inHold(frame.t_ms - lag) === hold,
    ).length;
    return {
      seconds: round1(seconds),
      page_frames: pageFrames,
      captured,
      dropped,
      delivered_pct: pageFrames === 0 ? 0 : round1((100 * captured) / pageFrames),
      delivered_fps: seconds === 0 ? 0 : round1(captured / seconds),
      longest_miss: longest,
      worst_window_dropped_pct: worstWindow(
        segments,
        Math.max(1, Math.round(DROP_WINDOW_MS / interval)),
      ),
      hitch_ms_per_s: seconds === 0 ? 0 : round1((dropped * interval) / seconds),
      repeated,
      partial,
    };
  };

  let arrival = 0;
  let page = 0;
  decoded.forEach((frame, i) => {
    const before = decoded[i - 1];
    if (before?.index != null && frame.index !== null && frame.index < before.index) {
      arrival += 1;
    }
    if (before?.id != null && frame.id !== null && frame.id < before.id) {
      page += 1;
    }
  });

  // Inputs: the marker frame to the first filmed frame that shows its marker.
  const markerFrames = snapshot.constants.marker.frames;
  const inputs = snapshot.inputs.map((event): InputLatency => {
    const state: MarkerState = event.type === 'keydown' ? 'key' : 'pointer';
    const marker = event.marker_frame;
    let first: DecodedFrame | undefined;
    if (marker !== null) {
      for (let id = marker; id < marker + markerFrames && first === undefined; id++) {
        const frame = byId.get(id);
        first = frame?.marker === state ? frame : undefined;
      }
    }
    const markerAt = marker === null ? null : rafAt(marker);
    return {
      type: event.type,
      key: event.key ?? null,
      marker_frame: marker,
      input_to_marker_ms: event.marker_t === null ? null : round1(event.marker_t - event.t),
      marker_to_capture_ms:
        first === undefined || markerAt === null ? null : round1(first.t_ms - markerAt),
      frames_late: first?.id == null || marker === null ? null : first.id - marker,
      blocked: marker !== null && blocked.has(marker),
    };
  });

  const measured = { ...parameters, expected_interval_ms: interval };
  const controls: Control[] = [];
  const transitions: TransitionTiming[] = [];
  if (input.sequence !== null) {
    const sequence = input.sequence;
    const windows = stepWindows(records);
    const placeOf = new Map<DecodedFrame, number>(decoded.map((frame, i) => [frame, i]));
    /** The first filmed frame showing page frame `id` or a later one. */
    const filmedFrom = (id: number): DecodedFrame | undefined => {
      for (let k = id; k <= lastId; k++) {
        const frame = byId.get(k);
        if (frame !== undefined) {
          return frame;
        }
      }
      return undefined;
    };
    const analyse = (cue: string, region: Box) => {
      const step = cueStep(records, cue);
      const window = windows.find((each) => each.step === step);
      return {
        step,
        metrics:
          window === undefined
            ? null
            : analyseFrames(sequence, [{ ...window, region }], measured).steps[0]!,
      };
    };
    const geometry = snapshot.geometry;
    const lanes = bound(geometry.lanes);
    const cueName = (frame: number): string =>
      snapshot.cues.find((cue) => cue.start_frame === frame)?.name ?? `frame ${String(frame)}`;

    for (const defect of snapshot.defects) {
      if (defect.kind === 'hitch') {
        const cue = cueName(defect.frame);
        const step = cueStep(records, cue);
        const s = defect.frame;
        const filmed = [s - 1, s, s + 1].every((id) => byId.has(id));
        // The display stalls from the last frame filmed before the hitch to the first after it.
        let lastBefore: DecodedFrame | undefined;
        for (let id = s - 1; id >= firstId && lastBefore === undefined; id--) {
          lastBefore = byId.get(id);
        }
        const firstAfter = filmedFrom(s + 1);
        // The analysers over the lanes, a few frames either side of where the page blocked.
        const stepWindow = windows.find((each) => each.step === step);
        const around =
          stepWindow === undefined || lastBefore === undefined || firstAfter === undefined
            ? null
            : analyseFrames(
                sequence,
                [
                  {
                    ...stepWindow,
                    anchor: 'begin',
                    anchor_ms: lastBefore.t_ms - HITCH_MARGIN_FRAMES * interval,
                    end_ms: firstAfter.t_ms + HITCH_MARGIN_FRAMES * interval,
                    page_still_at_ms: null,
                    page: null,
                    region: lanes,
                  } satisfies StepWindow,
                ],
                measured,
              ).steps[0]!.pacing;
        const stall =
          around === null || around.missed_frames === 0
            ? undefined
            : { missed: around.missed_frames, gap_ms: around.longest_stall_ms };
        // The camera's own view, from the barcodes: the whole display-change gap from the
        // frame before the hitch to the frame after it, less the two frames it delivered.
        const gap =
          lastBefore === undefined || firstAfter === undefined
            ? null
            : firstAfter.t_ms - lastBefore.t_ms;
        const longest =
          filmedFrom(s) === undefined || lastBefore === undefined
            ? null
            : filmedFrom(s)!.t_ms - lastBefore.t_ms;
        controls.push({
          kind: 'hitch',
          cue,
          step,
          frame: s,
          filmed,
          found: stall !== undefined,
          expected: defect.frames,
          measured: stall?.missed ?? null,
          camera_measured:
            filmed && gap !== null ? Math.max(0, Math.round(gap / interval) - 2) : null,
          unit: 'frames',
          note:
            stall !== undefined
              ? `a stall of ${String(stall.gap_ms)} ms; the page saw ${String(round1(defect.observed_gap_ms ?? 0))} ms between its frames`
              : longest !== null && longest > measured.still_window_ms
                ? `no stall: the display did not change for ${String(round1(longest))} ms, longer than the analysers' still window of ${String(measured.still_window_ms)} ms, which ends their run of motion`
                : 'no stall in the lanes where the page blocked',
        });
      } else if (defect.kind === 'shift') {
        if (defect.dx <= 0) {
          continue;
        }
        const cue = cueName(snapshot.cues.find((each) => each.name === 'shift')?.start_frame ?? -1);
        const region = bound([defect.before, defect.after]);
        const { step, metrics } = analyse('shift', region);
        const shown = filmedFrom(defect.frame);
        const filmed = shown !== undefined && byId.has(defect.frame - 1);
        const at =
          metrics?.first_change_ms == null ? null : metrics.anchor_ms + metrics.first_change_ms;
        const onTime =
          shown !== undefined && at !== null && Math.abs(at - shown.t_ms) < SAME_FRAME_MS;
        const place = shown === undefined ? undefined : placeOf.get(shown);
        const box =
          onTime && place !== undefined && place > 0
            ? changedBox(sequence, place - 1, place, region)
            : null;
        const dx = box === null ? null : box.w - defect.before.w;
        const tolerance = CONTROL_CELLS * sequence.cell_css;
        controls.push({
          kind: 'shift',
          cue: cue.startsWith('frame') ? 'shift' : cue,
          step,
          frame: defect.frame,
          filmed,
          found: dx !== null && Math.abs(dx - defect.dx) <= tolerance,
          expected: defect.dx,
          measured: dx,
          unit: 'px',
          note:
            at === null
              ? 'no change in the shift row'
              : onTime
                ? `the shift row changed at the first frame filmed after the shift, by ${String(box?.w ?? 0)} px across`
                : `the shift row first changed ${String(round1(at - (shown?.t_ms ?? at)))} ms from the frame that showed the shift`,
        });
      } else {
        const cue = cueName(defect.frame);
        const { step, metrics } = analyse(cue, geometry.stage);
        const shown = byId.get(defect.frame);
        const filmed = shown !== undefined;
        const flash = (metrics?.flashes ?? []).find(
          (each) =>
            shown !== undefined &&
            Math.abs(metrics!.anchor_ms + each.at_ms - shown.t_ms) < SAME_FRAME_MS,
        );
        const tolerance = CONTROL_CELLS * sequence.cell_css;
        const covers =
          flash !== undefined &&
          Math.abs(flash.box.x - geometry.stage.x) <= tolerance &&
          Math.abs(flash.box.y - geometry.stage.y) <= tolerance &&
          Math.abs(flash.box.w - geometry.stage.w) <= tolerance &&
          Math.abs(flash.box.h - geometry.stage.h) <= tolerance;
        controls.push({
          kind: 'flash',
          cue,
          step,
          frame: defect.frame,
          filmed,
          found: covers,
          expected: 1,
          measured: flash?.frames ?? null,
          unit: 'frames',
          note: !filmed
            ? 'the camera did not film the flash frame'
            : flash === undefined
              ? 'no flash in the stage at the frame that showed it'
              : covers
                ? `a flash over the stage, shown ${String(flash.shown_ms)} ms`
                : 'a flash, but not over the whole stage',
        });
      }
    }

    for (const cue of snapshot.cues) {
      if (
        !['fade', 'slide', 'wipe'].includes(cue.name) ||
        cue.start_frame == null ||
        cue.end_frame == null
      ) {
        continue;
      }
      const { step, metrics } = analyse(cue.name, geometry.stage);
      // The frames that visibly moved: a slide or wipe frame whose edge moved less than a
      // pixel (an ease's first and last frames) drew what the frame before it did.
      const drawn = cue.drawn ?? [];
      const moved = drawn.filter(
        (frame, i) => frame.px === null || frame.px !== (i === 0 ? 0 : drawn[i - 1]!.px),
      );
      const start = filmedFrom(moved[0]?.frame ?? cue.start_frame);
      const end = filmedFrom(moved.at(-1)?.frame ?? cue.end_frame);
      const error = (
        offset: number | null | undefined,
        frame: DecodedFrame | undefined,
      ): number | null =>
        offset == null || frame === undefined || metrics === null
          ? null
          : round1(metrics.anchor_ms + offset - frame.t_ms);
      transitions.push({
        cue: cue.name,
        step,
        first_change_error_ms: error(metrics?.first_change_ms, start),
        settle_error_ms: error(metrics?.settle_ms, end),
      });
    }
  }

  let overhead: Overhead | null = null;
  if (input.off !== null) {
    overhead = {
      camera_on: holdIntervals(snapshot, epoch, holds, interval),
      camera_off: holdIntervals(
        input.off.snapshot,
        epochOf(input.off.records),
        holdsOf(input.off.records),
        interval,
      ),
    };
  }

  const take = records.find((record) => record.kind === 'take') as
    { machine?: unknown } | undefined;
  const machine = z
    .object({ platform: z.string(), cpus: z.number(), loadavg: z.array(z.number()) })
    .safeParse(take?.machine);
  return {
    run: input.run,
    frames: {
      captured: decoded.length,
      readable: readable.length,
      page_frames: lastId - firstId + 1,
    },
    refresh: {
      page_interval_ms: pageInterval,
      barcode_interval_ms: barcodeMedian,
      hz: barcodeMedian === null ? null : round1(1000 / barcodeMedian),
    },
    holds: delivery(true),
    boundaries: delivery(false),
    timestamp_error_ms: timestampError,
    out_of_order: { arrival, page },
    inputs,
    input_to_first_frame_ms: stats(
      inputs
        .filter((each) => !each.blocked)
        .map((each) => each.marker_to_capture_ms)
        .filter((ms): ms is number => ms !== null),
    ),
    fidelity: {
      readable_pct: decoded.length === 0 ? 0 : round1((100 * readable.length) / decoded.length),
      min_luma_margin:
        readable.length === 0 ? null : Math.min(...readable.map((frame) => frame.margin ?? 0)),
      worst_bar_distance:
        readable.length === 0
          ? null
          : Math.max(...readable.map((frame) => frame.bar_distance ?? 0)),
    },
    controls,
    transitions,
    overhead,
    page_errors: snapshot.errors.length,
    load: machine.success ? machine.data : null,
  };
}

/** One scalar measure over a profile's runs: each run's value, their median, and spread. */
export interface Measure {
  runs: (number | null)[];
  median: number | null;
  /** The largest minus the smallest: the run-to-run noise floor. */
  spread: number | null;
}

/**
 * What a capture cannot tell apart from its own noise. `vidtk audit --calibration` reads
 * a metric no larger than these as below resolution; null when a profile cannot say.
 */
export interface Resolution {
  /** A latency or settle time: one capture time's jitter (p95 less median), plus the median's spread over runs. */
  latency_ms: number | null;
  /** A stall: the camera's own longest run of missed frames during holds, or a hitch size's largest error. */
  stall_frames: number | null;
  /** Hitch time per second: the camera's own during holds. */
  hitch_ms_per_s: number | null;
  /** Dropped frames in the worst window: the camera's own during holds. */
  dropped_pct: number | null;
}

export interface CalibrationProfile<R = unknown> {
  kind: 'vidtk.calibration';
  calibration_version: typeof CALIBRATION_VERSION;
  backend: string;
  camera: string;
  window: { width: number; height: number; scale: number } | null;
  /** The engine filmed, as the take's receipt names it. */
  engine: string | null;
  repeats: number;
  /** The interval the frame analysers judge pacing against: the refresh the camera saw. */
  expected_interval_ms: number;
  refresh_hz: number | null;
  measures: Record<string, Measure>;
  resolution: Resolution;
  floors: Record<string, number>;
  verdict: { ok: boolean; reasons: string[] };
  runs: R[];
}

/** A measure from each run's value. */
export function measureOf(values: readonly (number | null)[]): Measure {
  const present = values.filter(
    (value): value is number => value !== null && Number.isFinite(value),
  );
  return {
    runs: [...values],
    median: stats(present).median,
    spread: present.length === 0 ? null : round1(Math.max(...present) - Math.min(...present)),
  };
}

/** The measures of a GUI profile, by name, from each run. */
const GUI_MEASURES: Record<string, (run: RunProfile) => number | null> = {
  refresh_ms: (run) => run.refresh.barcode_interval_ms,
  hold_delivered_pct: (run) => run.holds.delivered_pct,
  hold_delivered_fps: (run) => run.holds.delivered_fps,
  hold_longest_miss_frames: (run) => run.holds.longest_miss,
  hold_worst_window_dropped_pct: (run) => run.holds.worst_window_dropped_pct,
  hold_hitch_ms_per_s: (run) => run.holds.hitch_ms_per_s,
  boundary_delivered_pct: (run) => run.boundaries.delivered_pct,
  boundary_longest_miss_frames: (run) => run.boundaries.longest_miss,
  repeated_frames: (run) => run.holds.repeated + run.boundaries.repeated,
  partial_frames: (run) => run.holds.partial + run.boundaries.partial,
  timestamp_error_median_ms: (run) => run.timestamp_error_ms.median,
  timestamp_error_p95_ms: (run) => run.timestamp_error_ms.p95,
  timestamp_error_max_ms: (run) => run.timestamp_error_ms.max,
  input_to_first_frame_median_ms: (run) => run.input_to_first_frame_ms.median,
  input_to_first_frame_max_ms: (run) => run.input_to_first_frame_ms.max,
  readable_pct: (run) => run.fidelity.readable_pct,
  hitch_size_error_frames: (run) => {
    const errors = run.controls
      .filter((control) => control.kind === 'hitch' && control.measured !== null)
      .map((control) => Math.abs(control.measured! - control.expected));
    return errors.length === 0 ? null : Math.max(...errors);
  },
  overhead_camera_on_p95_ms: (run) => run.overhead?.camera_on.p95 ?? null,
  overhead_camera_off_p95_ms: (run) => run.overhead?.camera_off.p95 ?? null,
  overhead_camera_on_late_pct: (run) => run.overhead?.camera_on.late_pct ?? null,
  overhead_camera_off_late_pct: (run) => run.overhead?.camera_off.late_pct ?? null,
};

const maxOf = (values: readonly (number | null)[]): number | null => {
  const present = values.filter((value): value is number => value !== null);
  return present.length === 0 ? null : Math.max(...present);
};

/** The positive controls a run missed although the camera filmed them, as reasons. */
function controlReasons(runs: readonly RunProfile[]): string[] {
  const reasons: string[] = [];
  for (const run of runs) {
    for (const control of run.controls.filter((each) => each.filmed && !each.found)) {
      reasons.push(
        `run ${String(run.run)}: the ${control.cue} control was filmed but not found: ${control.note}`,
      );
    }
  }
  const cues = [...new Set(runs.flatMap((run) => run.controls.map((control) => control.cue)))];
  for (const cue of cues) {
    if (
      runs.every((run) =>
        run.controls.filter((c) => c.cue === cue).every((c) => !c.filmed && !c.found),
      )
    ) {
      reasons.push(`the ${cue} control was never filmed cleanly in ${String(runs.length)} runs`);
    }
  }
  return reasons;
}

/** Aggregate a GUI camera's runs into its profile, with its verdict. */
export function guiProfile(
  runs: readonly RunProfile[],
  about: {
    backend: string;
    camera: string;
    window: CalibrationProfile['window'];
    engine: string | null;
    /** Each run's take failures, in the order of `runs`. */
    takeFailures: readonly string[][];
  },
): CalibrationProfile<RunProfile> {
  const measures = Object.fromEntries(
    Object.entries(GUI_MEASURES).map(([name, of]) => [name, measureOf(runs.map(of))]),
  );
  const interval = measures.refresh_ms?.median ?? DEFAULT_PARAMETERS.expected_interval_ms;
  const jitter = maxOf(
    runs.map((run) =>
      run.timestamp_error_ms.p95 === null || run.timestamp_error_ms.median === null
        ? null
        : run.timestamp_error_ms.p95 - run.timestamp_error_ms.median,
    ),
  );
  const reasons = [
    ...about.takeFailures.flatMap((failures, i) =>
      failures.map(
        (failure) => `run ${String(runs[i]?.run ?? i + 1)}: the take failed: ${failure}`,
      ),
    ),
    ...runs
      .filter((run) => run.holds.delivered_pct < DELIVERED_FLOOR_PCT)
      .map(
        (run) =>
          `run ${String(run.run)}: the camera delivered ${String(run.holds.delivered_pct)}% of the page's frames during holds, under the floor of ${String(DELIVERED_FLOOR_PCT)}%`,
      ),
    ...runs
      .filter((run) => run.fidelity.readable_pct < READABLE_FLOOR_PCT)
      .map(
        (run) =>
          `run ${String(run.run)}: ${String(run.fidelity.readable_pct)}% of its frames read, under the floor of ${String(READABLE_FLOOR_PCT)}%`,
      ),
    ...runs
      .filter((run) => run.page_errors > 0)
      .map(
        (run) =>
          `run ${String(run.run)}: the page logged ${String(run.page_errors)} errors while drawing`,
      ),
    ...controlReasons(runs),
  ];
  return {
    kind: 'vidtk.calibration',
    calibration_version: CALIBRATION_VERSION,
    backend: about.backend,
    camera: about.camera,
    window: about.window,
    engine: about.engine,
    repeats: runs.length,
    expected_interval_ms: interval,
    refresh_hz: round1(1000 / interval),
    measures,
    resolution: {
      latency_ms:
        jitter === null ? null : round1(jitter + (measures.timestamp_error_median_ms?.spread ?? 0)),
      stall_frames: maxOf([
        ...(measures.hold_longest_miss_frames?.runs ?? []),
        ...(measures.hitch_size_error_frames?.runs ?? []),
      ]),
      hitch_ms_per_s: maxOf(measures.hold_hitch_ms_per_s?.runs ?? []),
      dropped_pct: maxOf(measures.hold_worst_window_dropped_pct?.runs ?? []),
    },
    floors: { delivered_pct: DELIVERED_FLOOR_PCT, readable_pct: READABLE_FLOOR_PCT },
    verdict: { ok: reasons.length === 0, reasons },
    runs: [...runs],
  };
}

/** A measure that two profiles bracketing a run disagree on by more than their noise. */
export interface Drift {
  measure: string;
  before: number;
  after: number;
  /** The larger of the two profiles' spreads for it. */
  noise_floor: number;
}

/**
 * Compare the profiles taken before and after a measurement run. The run is unstable
 * when a measure's medians differ by more than the larger of the two profiles' spreads:
 * the machine or the camera changed under it. A profile of one run has no spread, so any
 * difference counts; bracket with profiles of two runs or more.
 */
export function bracket(
  before: Pick<CalibrationProfile, 'measures'>,
  after: Pick<CalibrationProfile, 'measures'>,
): { stable: boolean; drifts: Drift[] } {
  const drifts: Drift[] = [];
  for (const [name, a] of Object.entries(before.measures)) {
    const b = after.measures[name];
    if (b === undefined || a.median === null || b.median === null) {
      continue;
    }
    const floor = Math.max(a.spread ?? 0, b.spread ?? 0);
    if (Math.abs(a.median - b.median) > floor) {
      drifts.push({ measure: name, before: a.median, after: b.median, noise_floor: floor });
    }
  }
  return { stable: drifts.length === 0, drifts };
}

/** The profile fields a reader needs, checked when `calibration.json` is read back. */
export const ProfileSchema = z.looseObject({
  kind: z.literal('vidtk.calibration'),
  calibration_version: z.literal(CALIBRATION_VERSION),
  backend: z.string(),
  camera: z.string(),
  expected_interval_ms: z.number().positive(),
  measures: z.record(
    z.string(),
    z.object({
      runs: z.array(z.number().nullable()),
      median: z.number().nullable(),
      spread: z.number().nullable(),
    }),
  ),
  resolution: z.object({
    latency_ms: z.number().nullable(),
    stall_frames: z.number().nullable(),
    hitch_ms_per_s: z.number().nullable(),
    dropped_pct: z.number().nullable(),
  }),
  verdict: z.object({ ok: z.boolean(), reasons: z.array(z.string()) }),
});
export type ProfileSummary = z.infer<typeof ProfileSchema>;
