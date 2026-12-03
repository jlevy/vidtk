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
 *   showing, how many the camera delivered: over the whole span, and during *holds* (the
 *   driver asleep in a step's hold, between the scans the take makes as the hold starts
 *   and ends) and at *step boundaries* (everything else: the input, its wait, the scans)
 *   separately, since a camera that misses frames only while the driver works says so.
 *   Frames are ordered by the id their barcode shows, never by arrival.
 * - **Repeated** frames (one page frame filmed twice) and **partial** ones (unreadable: a
 *   grey or split barcode cell, a split or blended colour bar).
 * - **Timestamp error**: each frame's capture time minus the rAF time of the page frame it
 *   shows; and, once their median (the camera's constant delay) is taken out, how many
 *   land within half a refresh of where they belong.
 * - **Pacing**: each interval between consecutive captured frames against the page's own
 *   between the frames they show, in frames of the refresh; and what the analysers would
 *   read off the camera alone on a page that never stalls (`CameraFloor`).
 * - **Input to first frame**: from the page's marker frame for an input to the first
 *   captured frame showing that marker.
 * - **Fidelity**: the barcode's readability and luma margin, the colour bar's distance.
 * - **Controls**: what the analysers measured of each defect the stage's constants say it
 *   injects (each hitch, as a stall in the lanes of constant motion; the layout shift, as
 *   a change in the shift row, its distance the changed box's width less the block's; the
 *   one-frame flash), in the step that cued it, at the frame that showed it, against the
 *   size the page logged, as a score from 0 (not measured) to 1 (the size it was).
 * - **Overhead**: the page's rAF intervals during holds with the camera on, and with none.
 * - **Load**: the take's machine stamp.
 *
 * src/measure/quality.ts scores and aggregates the runs into a profile. Pure: no file is
 * read and no program run.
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
  presentationEvents,
  type StepWindow,
} from './analyse.js';
import { CalibrationConstantsSchema, type FrameRead, type MarkerState } from './barcode.js';
import { stepWindows } from './take.js';

/** The version of `calibration.json`; a reader refuses any other. */
export const CALIBRATION_VERSION = 2;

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
 * run of changes, which needs a frame on each side. Margins of 1.5, 2.5, and 3.5 frames
 * measured every one of the 18 hitches of the six Chrome runs profiled
 * (docs/project/research/research-2026-12-02-capture-calibration.md) at the same size;
 * 2.5 keeps two frames either side with half a frame to spare for a late one.
 */
export const HITCH_MARGIN_FRAMES = 2.5;

/**
 * The window sizes, in page frames, a camera's own misses are counted over
 * (`CameraFloor.missed_in_window`): doubling from a few frames to a little over four
 * seconds at 60 Hz, so a step's motion of any length up to that is compared with a window
 * no shorter than itself and less than twice as long. Past the last, rates compare.
 */
export const FLOOR_WINDOW_SLOTS = [4, 8, 16, 32, 64, 128, 256] as const;

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });

/** The page's snapshot, the fields this module reads. */
export const SnapshotSchema = z.looseObject({
  version: z.literal(1),
  constants: CalibrationConstantsSchema.extend({
    /** Each cue the stage injects, by name: its kind, and a hitch's frames. */
    cues: z.record(
      z.string(),
      z.looseObject({ kind: z.string(), frames: z.number().int().positive().optional() }),
    ),
  }),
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
      /** The cue's number, from 1, which its defects name it by; none for a rejected cue. */
      seq: z.number().int().optional(),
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
        cue: z.number().int().optional(),
        frames: z.number().int(),
        frame: z.number().int(),
        interval_ms: z.number(),
        observed_gap_ms: z.number().nullable(),
      }),
      z.looseObject({
        kind: z.literal('shift'),
        cue: z.number().int().optional(),
        frame: z.number().int(),
        dx: z.number(),
        before: Rect,
        after: Rect,
      }),
      z.looseObject({
        kind: z.literal('flash'),
        cue: z.number().int().optional(),
        frame: z.number().int(),
      }),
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

/** The control kinds the analysers are tested on, as the stage's constants name them. */
const CONTROL_KINDS: readonly string[] = ['hitch', 'shift', 'flash'];

/** A positive control: an injected defect, and what the analysers measured of it. */
export interface Control {
  kind: ControlKind;
  cue: string;
  /** The step whose wait named the cue, from 0; null when no step did. */
  step: number | null;
  /** The page frame the defect began at; null when the page never injected it. */
  frame: number | null;
  /**
   * The page frames a reading of it needs that the camera did not capture: for a hitch the
   * frame before the block, the blocked frame, and the frame after it; for a shift the
   * frame before it and the frame that shows it; for a flash the flash frame. 0 when the
   * camera captured them all; null when the page never injected it. The analysers can
   * still measure a hitch or a shift the camera missed a frame of, from the frames either
   * side, but the size they read then includes the camera's miss.
   */
  camera_missed: number | null;
  /** The size the cue asked the page for. */
  injected: number;
  /**
   * The size the page drew, by its own record: for a hitch, the frames its own clock
   * missed across the block (`pageHitchFrames`), which a busy machine stretches past
   * the injected size; for a shift, the distance the page moved the block; for a flash,
   * one frame. What the capture is scored against.
   */
  expected: number;
  /** The size the analysers measured. */
  measured: number | null;
  /**
   * How near the measured size is to the size the page drew, from 0 (not measured) to 1
   * (the size it was): `controlScore`.
   */
  score: number;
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

/** How near the captured frames' times are to the page's, once the camera's delay is out. */
export interface Timing {
  /** Frames timed: each page frame's first capture, a hitch's held-back frames left out. */
  frames: number;
  /** Of them, those whose error is within half a refresh of the median: in the right frame. */
  within_half_frame: number;
  /** Each frame's distance from the median error. */
  deviation_ms: Stats;
}

/** Each interval between consecutive captured frames against the page's own, in frames. */
export interface PacingMatch {
  /** Consecutive pairs compared: in capture order, neither of them a hitch's frame. */
  pairs: number;
  /** Pairs whose captured interval rounds to the same number of frames as the page's. */
  matched: number;
  /** The mean of |captured - page| over the pairs, in frames of the refresh. */
  mean_error_frames: number | null;
}

/**
 * What the frame analysers would read off this camera alone, on a page that drew every
 * frame (src/measure/analyse.ts rounds each gap between display changes to frames the
 * same way): the frames it alone made look missed, by dropping them or by delivering one
 * late, with the page's own late frames taken out.
 */
export interface CameraFloor {
  /** The longest stall it made, in missed frames. */
  longest_stall_frames: number;
  /** The most frames it made look missed in any window of `slots` page frames. */
  missed_in_window: { slots: number; missed: number }[];
  /** The percentage it made look dropped in the worst `DROP_WINDOW_MS`. */
  worst_window_dropped_pct: number;
  /** Milliseconds of frames it made look missed per second. */
  hitch_ms_per_s: number;
}

export interface RunProfile {
  run: number;
  frames: { captured: number; readable: number; page_frames: number };
  refresh: { page_interval_ms: Stats; barcode_interval_ms: number | null; hz: number | null };
  /** Over every page frame from the first filmed to the last, then holds and boundaries. */
  delivery: Delivery;
  holds: Delivery;
  boundaries: Delivery;
  timestamp_error_ms: Stats;
  timing: Timing;
  pacing: PacingMatch;
  floor: CameraFloor;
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

/** The most missed slots in any `windowSlots` consecutive slots of a segment. */
function mostMissed(segments: readonly boolean[][], windowSlots: number): number {
  let most = 0;
  for (const slots of segments) {
    const size = Math.min(windowSlots, slots.length);
    let missed = slots.slice(0, size).filter((slot) => !slot).length;
    most = Math.max(most, missed);
    for (let end = size; end < slots.length; end++) {
      missed += (slots[end] ? 0 : 1) - (slots[end - size] ? 0 : 1);
      most = Math.max(most, missed);
    }
  }
  return most;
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

/**
 * The frames a hitch's page missed by its own clock: the gap it saw from the blocked
 * frame to the next, in its own refresh intervals, less the one a frame always takes.
 * The page blocks for the injected frames and `hitchEnd` more, so on a machine that
 * keeps up this is the injected size; a busy one runs the block long, and a CI runner on
 * 2026-12-03 drew a 1-frame hitch as 50.1 ms, 2 frames missed. Null when the page never
 * drew the frame after the block.
 */
export function pageHitchFrames(defect: {
  interval_ms: number;
  observed_gap_ms: number | null;
}): number | null {
  return defect.observed_gap_ms === null || defect.interval_ms <= 0
    ? null
    : Math.max(0, Math.round(defect.observed_gap_ms / defect.interval_ms) - 1);
}

/**
 * How near a control's measured size is to the size the page drew, from 0 to 1: the smaller
 * over the larger. A hitch compares the display gaps its counts mean (n missed frames
 * hold the display for n + 1), so a one-frame hitch read as two scores 2/3, not 1/2: the
 * gap is what a viewer sees and what the analysers time. A control not measured, or
 * measured as nothing or the wrong way, scores 0.
 */
export function controlScore(kind: ControlKind, expected: number, measured: number | null): number {
  if (measured === null || measured <= 0 || expected <= 0) {
    return 0;
  }
  const [a, b] = kind === 'hitch' ? [expected + 1, measured + 1] : [expected, measured];
  return Math.min(a, b) / Math.max(a, b);
}

/**
 * How much of `target` `box` covers, as their intersection over their union; 1 when
 * every edge is within `tolerance` of the target's.
 */
function overlap(box: Box, target: Box, tolerance: number): number {
  const edges = [
    box.x - target.x,
    box.y - target.y,
    box.x + box.w - target.x - target.w,
    box.y + box.h - target.y - target.h,
  ];
  if (edges.every((edge) => Math.abs(edge) <= tolerance)) {
    return 1;
  }
  const w = Math.max(0, Math.min(box.x + box.w, target.x + target.w) - Math.max(box.x, target.x));
  const h = Math.max(0, Math.min(box.y + box.h, target.y + target.h) - Math.max(box.y, target.y));
  const union = box.w * box.h + target.w * target.h - w * h;
  return union <= 0 ? 0 : (w * h) / union;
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
  // Each page frame's first capture, in capture order: what the display showed, in turn.
  const shown = [...byId.values()].sort((a, b) => a.t_ms - b.t_ms);
  const errors = shown
    .filter((frame) => !blocked.has(frame.id!))
    .map((frame) => frame.t_ms - rafAt(frame.id!)!);
  const timestampError = stats(errors);
  const lag = timestampError.median ?? 0;
  const deviations = errors.map((error) => Math.abs(error - lag));
  const timing: Timing = {
    frames: deviations.length,
    within_half_frame: deviations.filter((deviation) => deviation <= interval / 2).length,
    deviation_ms: stats(deviations),
  };

  // Pacing: each captured interval against the page's, and the frames the camera alone
  // made look missed: the analysers' count over each presentation event of the captured
  // gaps (`presentationEvents`: a gap of g frames reads as g - 1 missed, and a frame
  // bunched with the one before counts with it), less the vsyncs the page itself skipped
  // between the frames it drew, in stretches between the hitches' frames.
  let pairs = 0;
  let matched = 0;
  let errorFrames = 0;
  const stretches: DecodedFrame[][] = [[]];
  for (const frame of shown) {
    if (blocked.has(frame.id!)) {
      stretches.push([]);
    } else {
      stretches.at(-1)!.push(frame);
    }
  }
  const slotRuns: boolean[][] = [];
  let longestStall = 0;
  let apparent = 0;
  for (const stretch of stretches) {
    const slots: boolean[] = [];
    slotRuns.push(slots);
    for (let i = 1; i < stretch.length; i++) {
      const captured = (stretch[i]!.t_ms - stretch[i - 1]!.t_ms) / interval;
      const drawn = (rafAt(stretch[i]!.id!)! - rafAt(stretch[i - 1]!.id!)!) / interval;
      pairs += 1;
      matched += Math.round(captured) === Math.round(drawn) ? 1 : 0;
      errorFrames += Math.abs(captured - drawn);
    }
    const gaps = stretch.slice(1).map((frame, i) => frame.t_ms - stretch[i]!.t_ms);
    for (const [start, end] of presentationEvents(gaps, interval)) {
      const a = stretch[start]!;
      const b = stretch[end]!;
      const captured = (b.t_ms - a.t_ms) / interval;
      const drawn = (rafAt(b.id!)! - rafAt(a.id!)!) / interval;
      const frames = end - start;
      const missed = Math.max(
        0,
        Math.round(captured) - Math.round(drawn) + (b.id! - a.id!) - frames,
      );
      longestStall = Math.max(longestStall, missed);
      apparent += missed;
      slots.push(
        ...new Array<boolean>(missed).fill(false),
        ...new Array<boolean>(frames).fill(true),
      );
    }
  }
  const pacing: PacingMatch = {
    pairs,
    matched,
    mean_error_frames: pairs === 0 ? null : Math.round((100 * errorFrames) / pairs) / 100,
  };
  const spanSeconds = shown.length < 2 ? 0 : (shown.at(-1)!.t_ms - shown[0]!.t_ms) / 1000;
  const dropSlots = Math.max(1, Math.round(DROP_WINDOW_MS / interval));
  const floor: CameraFloor = {
    longest_stall_frames: longestStall,
    missed_in_window: FLOOR_WINDOW_SLOTS.map((slots) => ({
      slots,
      missed: mostMissed(slotRuns, slots),
    })),
    worst_window_dropped_pct: worstWindow(slotRuns, dropSlots),
    hitch_ms_per_s: spanSeconds === 0 ? 0 : round1((apparent * interval) / spanSeconds),
  };

  // Delivery over the whole span, holds, and boundaries, by page frame.
  type Span = 'all' | 'hold' | 'boundary';
  const within = (span: Span, t: number): boolean =>
    span === 'all' || inHold(t) === (span === 'hold');
  const delivery = (span: Span): Delivery => {
    const segments: boolean[][] = [];
    let current: boolean[] | null = null;
    let pageFrames = 0;
    let captured = 0;
    let longest = 0;
    let missRun = 0;
    for (let id = firstId; id <= lastId; id++) {
      const t = rafAt(id);
      if (t === null || !within(span, t)) {
        // A run of misses ends with its segment: two holds' misses are not one stall.
        current = null;
        missRun = 0;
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
    const from = rafAt(firstId) ?? 0;
    const to = rafAt(lastId) ?? 0;
    const inside = holds.reduce(
      (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
      0,
    );
    const seconds =
      Math.max(0, span === 'all' ? to - from : span === 'hold' ? inside : to - from - inside) /
      1000;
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
      if (before !== undefined && within(span, placeOf(frame))) {
        repeated += frame.index! - before.index! - 1;
      }
    });
    for (const frame of decoded) {
      if (frame.unreadable === null && frame.id !== null && within(span, placeOf(frame))) {
        repeated += seen.has(frame.id) ? 1 : 0;
      }
      if (frame.id !== null) {
        seen.add(frame.id);
      }
    }
    const partial = decoded.filter(
      (frame) => frame.unreadable !== null && within(span, frame.t_ms - lag),
    ).length;
    return {
      seconds: round1(seconds),
      page_frames: pageFrames,
      captured,
      dropped,
      delivered_pct: pageFrames === 0 ? 0 : round1((100 * captured) / pageFrames),
      delivered_fps: seconds === 0 ? 0 : round1(captured / seconds),
      longest_miss: longest,
      worst_window_dropped_pct: worstWindow(segments, dropSlots),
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
    type Defect = Snapshot['defects'][number];
    /** The cue a defect was injected on: the page numbers it, or its first frame names it. */
    const cueOf = (defect: Defect): string | undefined =>
      defect.cue !== undefined
        ? snapshot.cues.find((cue) => cue.seq === defect.cue)?.name
        : defect.kind === 'shift'
          ? 'shift'
          : snapshot.cues.find((cue) => cue.start_frame === defect.frame)?.name;
    const tolerance = CONTROL_CELLS * sequence.cell_css;

    const hitchControl = (defect: Extract<Defect, { kind: 'hitch' }>, cue: string): Control => {
      const step = cueStep(records, cue);
      const s = defect.frame;
      const missed = [s - 1, s, s + 1].filter((id) => !byId.has(id)).length;
      const drawn = pageHitchFrames(defect) ?? defect.frames;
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
      const measuredFrames = stall?.missed ?? null;
      const stretched =
        drawn === defect.frames
          ? ''
          : `; the page's own block ran ${String(drawn)} frames, not the ${String(defect.frames)} injected`;
      return {
        kind: 'hitch',
        cue,
        step,
        frame: s,
        camera_missed: missed,
        injected: defect.frames,
        expected: drawn,
        measured: measuredFrames,
        score: controlScore('hitch', drawn, measuredFrames),
        camera_measured:
          missed === 0 && gap !== null ? Math.max(0, Math.round(gap / interval) - 2) : null,
        unit: 'frames',
        note:
          (stall !== undefined
            ? `a stall of ${String(stall.gap_ms)} ms; the page saw ${String(round1(defect.observed_gap_ms ?? 0))} ms between its frames`
            : missed > 0
              ? `no stall: the camera did not film ${String(missed)} of the frames around the block`
              : longest !== null && longest > measured.still_window_ms
                ? `no stall: the display did not change for ${String(round1(longest))} ms, longer than the analysers' still window of ${String(measured.still_window_ms)} ms, and they took it as a pause`
                : 'no stall in the lanes where the page blocked') + stretched,
      };
    };

    const shiftControl = (defect: Extract<Defect, { kind: 'shift' }>, cue: string): Control => {
      const region = bound([defect.before, defect.after]);
      const { step, metrics } = analyse(cue, region);
      const shown = filmedFrom(defect.frame);
      const missed = [defect.frame - 1, defect.frame].filter((id) => !byId.has(id)).length;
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
      return {
        kind: 'shift',
        cue,
        step,
        frame: defect.frame,
        camera_missed: missed,
        injected: snapshot.constants.shift.dx,
        expected: defect.dx,
        measured: dx,
        score: controlScore('shift', defect.dx, dx),
        unit: 'px',
        note:
          at === null
            ? 'no change in the shift row'
            : onTime
              ? `the shift row changed at the first frame filmed after the shift, by ${String(box?.w ?? 0)} px across`
              : `the shift row first changed ${String(round1(at - (shown?.t_ms ?? at)))} ms from the frame that showed the shift`,
      };
    };

    const flashControl = (defect: Extract<Defect, { kind: 'flash' }>, cue: string): Control => {
      const { step, metrics } = analyse(cue, geometry.stage);
      const shown = byId.get(defect.frame);
      const filmed = shown !== undefined;
      const flash = (metrics?.flashes ?? []).find(
        (each) =>
          shown !== undefined &&
          Math.abs(metrics!.anchor_ms + each.at_ms - shown.t_ms) < SAME_FRAME_MS,
      );
      // How much of the stage the flash covered: its box against the stage's, within the
      // cells JPEG ringing can add or take at each edge.
      const cover = flash === undefined ? 0 : overlap(flash.box, geometry.stage, tolerance);
      const frames = flash?.frames ?? null;
      return {
        kind: 'flash',
        cue,
        step,
        frame: defect.frame,
        camera_missed: filmed ? 0 : 1,
        injected: 1,
        expected: 1,
        measured: frames,
        score: controlScore('flash', 1, frames) * cover,
        unit: 'frames',
        note: !filmed
          ? 'the camera did not film the flash frame'
          : flash === undefined
            ? 'no flash in the stage at the frame that showed it'
            : cover === 1
              ? `a flash over the stage, shown ${String(flash.shown_ms)} ms`
              : `a flash over ${String(Math.round(100 * cover))}% of the stage`,
      };
    };

    // Every control the stage's constants say it injects, each from its first defect; one
    // the page never injected scores 0, so a page or a cue that failed is not a pass.
    for (const [cue, spec] of Object.entries(snapshot.constants.cues)) {
      if (!CONTROL_KINDS.includes(spec.kind)) {
        continue;
      }
      const defect = snapshot.defects.find(
        (each) => cueOf(each) === cue && (each.kind !== 'shift' || each.dx > 0),
      );
      if (defect?.kind === 'hitch') {
        controls.push(hitchControl(defect, cue));
      } else if (defect?.kind === 'shift') {
        controls.push(shiftControl(defect, cue));
      } else if (defect?.kind === 'flash') {
        controls.push(flashControl(defect, cue));
      } else {
        const kind = spec.kind as ControlKind;
        const injected =
          kind === 'hitch'
            ? (spec.frames ?? 1)
            : kind === 'shift'
              ? snapshot.constants.shift.dx
              : 1;
        const rejected = snapshot.cues.find((each) => each.name === cue)?.rejected;
        controls.push({
          kind,
          cue,
          step: cueStep(records, cue),
          frame: null,
          camera_missed: null,
          injected,
          expected: injected,
          measured: null,
          score: 0,
          unit: kind === 'shift' ? 'px' : 'frames',
          note:
            rejected === undefined
              ? 'the page never injected it: its cue did not run'
              : `the page never injected it: ${rejected}`,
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
    delivery: delivery('all'),
    holds: delivery('hold'),
    boundaries: delivery('boundary'),
    timestamp_error_ms: timestampError,
    timing,
    pacing,
    floor,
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
