/**
 * A camera's quality, from its calibration runs (src/measure/calibration.ts): how near
 * what it captured is to what the page drew, scored from 0 to 100 on each dimension, with
 * a grade word from the score, what a profile of it can resolve, and the likely causes of
 * anything below good with what to try. A capture always differs from the page a little,
 * so nothing passes or fails here: each score says how similar the two were.
 *
 * Each run scores each dimension from 0 to 1 (`guiRunScores`); the profile's score for a
 * dimension is the median of its runs', shown out of 100 with the runs' spread, its noise
 * floor. The overall score weighs the dimensions by `WEIGHTS`.
 *
 * Pure: no file is read and no program run.
 */

import { z } from 'zod';
import { DEFAULT_PARAMETERS } from './analyse.js';
import {
  CALIBRATION_VERSION,
  type CameraFloor,
  type Control,
  FLOOR_WINDOW_SLOTS,
  type RunProfile,
  stats,
} from './calibration.js';

/** What a calibration scores. */
export const DIMENSIONS = [
  'delivery',
  'timing',
  'pacing',
  'controls',
  'fidelity',
  'overhead',
  'stability',
] as const;
export type Dimension = (typeof DIMENSIONS)[number];

/**
 * Each dimension's share of the overall score, out of 100. A dimension a profile cannot
 * score (no camera-off takes, a single run, a terminal's controls) leaves the others to
 * share its weight in proportion.
 */
export const WEIGHTS: Readonly<Record<Dimension, number>> = {
  /** A frame the camera missed reads in an audit as a frame the app missed. */
  delivery: 25,
  /** The direct test: whether the analysers recover the defects the page made, at their size. */
  controls: 25,
  /** How finely a latency or a settle time can be read. */
  timing: 15,
  /** How small a stall can be read: a frame delivered late reads as one missed. */
  pacing: 15,
  /** A frame that does not read is lost, and its page frame already counts under delivery. */
  fidelity: 10,
  /** The camera's cost to the page; Chrome's screencast measured none, so it is mostly a guard. */
  overhead: 5,
  /** Repeatability over the runs, which the spread beside every score also shows. */
  stability: 5,
};

export const GRADES = ['excellent', 'good', 'fair', 'poor'] as const;
export type Grade = (typeof GRADES)[number];

/**
 * The least score of each grade. A score is the share of frames, intervals, or sizes the
 * capture got right, so each band is a rate of frames wrong, read against a step of about
 * a second, 60 frames at 60 Hz (the calibration's holds are `CALIBRATION_HOLD_S`):
 *
 * - excellent, 99: under one frame in 100 wrong, so most one-second steps have none;
 * - good, 95: under one in 20, at most about three a second, so a step's metrics are
 *   right to a frame or so;
 * - fair, 85: under one in 7, several a step, so only effects of several frames read;
 * - poor: more than that.
 *
 * Measured against them (docs/project/research/research-2026-12-02-capture-calibration.md),
 * Chrome's screencast on a loaded Mac scored 97 and 93 overall in two profiles, and the
 * terminal's cast 100.
 */
export const GRADE_MIN: Readonly<Record<Grade, number>> = {
  excellent: 99,
  good: 95,
  fair: 85,
  poor: 0,
};

/** The grade of a score out of 100. */
export function gradeOf(score: number): Grade {
  return GRADES.find((grade) => score >= GRADE_MIN[grade]) ?? 'poor';
}

/**
 * Load average per core above which a run's machine was busy enough to explain a camera
 * that fell behind: past 0.7 a core, the usual point where a run queue starts to build,
 * the take's own processes (the engine, its camera, and vidtk) begin to wait for a core.
 * Not set from a contrast: every run profiled so far was above it (load 9.9 to 15.7 on 10
 * cores, docs/project/research/research-2026-12-02-capture-calibration.md), and no idle
 * machine has been profiled to show where the camera's misses stop.
 */
export const BUSY_LOAD_PER_CORE = 0.7;

/**
 * The least noise floor, in points, two profiles' scores are compared within: a profile
 * of one run has no spread of its own, and a score is rounded to 0.1.
 */
export const MIN_NOISE_POINTS = 1;

const round1 = (value: number): number => Math.round(value * 10) / 10;
const present = <T>(value: T | null | undefined): value is T =>
  value !== null && value !== undefined;
const spreadOf = (values: readonly number[]): number | null =>
  values.length === 0 ? null : round1(Math.max(...values) - Math.min(...values));
const maxOf = (values: readonly (number | null)[]): number | null => {
  const known = values.filter(present);
  return known.length === 0 ? null : Math.max(...known);
};

/** One scalar measure over a profile's runs: each run's value, their median, and spread. */
export interface Measure {
  runs: (number | null)[];
  median: number | null;
  /** The largest minus the smallest: the run-to-run noise floor. */
  spread: number | null;
}

/**
 * A measure from each run's value. Its median is by nearest rank, as `stats` and each
 * dimension's score take it, so of two runs it is the smaller value; it keeps two
 * decimals, not the one `stats` keeps, because a camera's intervals are off by 0.03
 * frames.
 */
export function measureOf(values: readonly (number | null)[]): Measure {
  const known = values
    .filter((value): value is number => present(value) && Number.isFinite(value))
    .sort((a, b) => a - b);
  const median = known.length === 0 ? null : known[Math.ceil(known.length / 2) - 1]!;
  return {
    runs: [...values],
    median: median === null ? null : Math.round(median * 100) / 100,
    spread: spreadOf(known),
  };
}

/** One dimension of a profile. */
export interface DimensionScore {
  /** The median of the runs' scores, out of 100. */
  score: number;
  /** How far short of a capture identical to what was drawn: 100 less the score. */
  gap: number;
  grade: Grade;
  weight: number;
  /** Each run's score, null for a run it could not be scored on, and their spread. */
  runs: (number | null)[];
  spread: number | null;
  /** What was measured, in a few words with its value. */
  value: string;
}

/** A profile's scores: overall, and by dimension. */
export interface Quality {
  /** The weighted mean of the dimensions' scores, out of 100; null when none could be scored. */
  score: number | null;
  gap: number | null;
  grade: Grade | null;
  /** Each run's overall score, over the dimensions a run has, and their spread. */
  runs: (number | null)[];
  spread: number | null;
  dimensions: Partial<Record<Dimension, DimensionScore>>;
}

/** The weighted mean of `scores` (each with its weight), ignoring the unknown. */
function weighted(scores: readonly [number | null, number][]): number | null {
  const known = scores.filter((pair): pair is [number, number] => pair[0] !== null);
  const weight = known.reduce((sum, [, w]) => sum + w, 0);
  return weight === 0 ? null : round1(known.reduce((sum, [s, w]) => sum + s * w, 0) / weight);
}

/**
 * Combine runs' scores (each dimension from 0 to 1, null where a run has none) into a
 * profile's: each dimension's median out of 100, and stability from the spread of the
 * runs' overall scores and the share of `attempted` runs that could be measured at all.
 */
export function combine(
  perRun: readonly Partial<Record<Dimension, number | null>>[],
  values: Partial<Record<Dimension, string>>,
  attempted: number,
): Quality {
  const dimensions: Partial<Record<Dimension, DimensionScore>> = {};
  const scored = (dimension: Dimension, runs: (number | null)[], value: string): void => {
    const known = runs.filter(present);
    if (known.length === 0) {
      return;
    }
    const score = stats(known).median!;
    dimensions[dimension] = {
      score,
      gap: round1(100 - score),
      grade: gradeOf(score),
      weight: WEIGHTS[dimension],
      runs,
      spread: spreadOf(known),
      value,
    };
  };
  for (const dimension of DIMENSIONS.filter((each) => each !== 'stability')) {
    scored(
      dimension,
      perRun.map((run) => {
        const value = run[dimension];
        return present(value) ? round1(100 * value) : null;
      }),
      values[dimension] ?? '',
    );
  }
  const runOverall = perRun.map((run) =>
    weighted(
      DIMENSIONS.filter((dimension) => dimensions[dimension] !== undefined).map((dimension) => {
        const value = run[dimension];
        return [present(value) ? 100 * value : null, WEIGHTS[dimension]];
      }),
    ),
  );
  const overallSpread = spreadOf(runOverall.filter(present));
  if (attempted >= 2) {
    const measured = runOverall.filter(present).length;
    const stability = round1((measured / attempted) * Math.max(0, 100 - (overallSpread ?? 0)));
    dimensions.stability = {
      score: stability,
      gap: round1(100 - stability),
      grade: gradeOf(stability),
      weight: WEIGHTS.stability,
      runs: [],
      spread: null,
      value:
        `overall scores within ${String(overallSpread ?? 0)} points over ${String(measured)} runs` +
        (measured < attempted ? ` (${String(measured)} of ${String(attempted)} measured)` : ''),
    };
  }
  const score = weighted(
    DIMENSIONS.filter((dimension) => dimensions[dimension] !== undefined).map((dimension) => [
      dimensions[dimension]!.score,
      WEIGHTS[dimension],
    ]),
  );
  return {
    score,
    gap: score === null ? null : round1(100 - score),
    grade: score === null ? null : gradeOf(score),
    runs: runOverall,
    spread: overallSpread,
    dimensions,
  };
}

/** A GUI run's score on each dimension it has, from 0 to 1. */
export function guiRunScores(run: RunProfile): Partial<Record<Dimension, number | null>> {
  const ratio = (part: number, whole: number): number | null => (whole === 0 ? null : part / whole);
  const overhead = run.overhead;
  return {
    delivery: ratio(run.delivery.captured, run.delivery.page_frames),
    timing: ratio(run.timing.within_half_frame, run.timing.frames),
    pacing: ratio(run.pacing.matched, run.pacing.pairs),
    controls:
      run.controls.length === 0
        ? null
        : run.controls.reduce((sum, control) => sum + control.score, 0) / run.controls.length,
    fidelity: ratio(run.frames.readable, run.frames.captured),
    // The page's frames that came late with the camera, against without: 1 when no more.
    overhead:
      overhead === null || overhead.camera_off.late_pct >= 100
        ? null
        : Math.min(1, (100 - overhead.camera_on.late_pct) / (100 - overhead.camera_off.late_pct)),
  };
}

/**
 * What a profile can resolve: a metric no larger than these, which the camera's own
 * error could make, reads in `vidtk audit --calibration` as below resolution.
 */
export interface Resolution {
  /**
   * The ± a latency or settle time can be read to: the worst run's capture-time
   * deviation from its median at p95, plus that median's spread over the runs.
   */
  latency_ms: number | null;
  /** The longest stall, in missed frames, the camera alone made: a stall no longer is its own. */
  stall_frames: number | null;
  /** The same in the median run, for a sense of how rare the longest was. */
  stall_frames_median: number | null;
  /** The most frames the camera alone made look missed in any window of that many page frames. */
  missed_in_window: { slots: number; missed: number }[];
  /** The camera's own dropped percentage in the worst `DROP_WINDOW_MS`, and its hitch rate. */
  dropped_pct: number | null;
  hitch_ms_per_s: number | null;
  /** The analysers' largest error in a hitch's size, in frames, over the runs. */
  stall_size_error_frames: number | null;
  /** The largest error of a transition's first change or settle, over the runs. */
  transition_ms: number | null;
  /** The runs that measured the one-frame flash, and the layout shift, at a good score. */
  flash: { measured: number; runs: number } | null;
  shift: { measured: number; runs: number } | null;
}

/** A likely cause of a dimension below good, from a run's evidence, and what to try. */
export interface Cause {
  dimension: Dimension;
  cause: string;
  remedy: string;
}

export interface CalibrationProfile<R = unknown> {
  kind: 'vidtk.calibration';
  calibration_version: typeof CALIBRATION_VERSION;
  backend: string;
  camera: string;
  window: { width: number; height: number; scale: number } | null;
  /** The engine filmed, as the take's receipt names it. */
  engine: string | null;
  /** The runs taken, measured or not. */
  repeats: number;
  /** The interval the frame analysers judge pacing against: the refresh the camera saw. */
  expected_interval_ms: number;
  refresh_hz: number | null;
  /** One line: the grade, what the profile can be trusted for, and what not. */
  summary: string;
  quality: Quality;
  resolution: Resolution;
  causes: Cause[];
  measures: Record<string, Measure>;
  /** Runs that could not be measured, and why. */
  failed_runs: { run: number; reasons: string[] }[];
  /** The runs measured. */
  runs: R[];
}

/** The measures of a GUI profile, by name, from each run: the values its scores come from. */
const GUI_MEASURES: Record<string, (run: RunProfile) => number | null> = {
  refresh_ms: (run) => run.refresh.barcode_interval_ms,
  delivered_pct: (run) => run.delivery.delivered_pct,
  hold_delivered_pct: (run) => (run.holds.page_frames === 0 ? null : run.holds.delivered_pct),
  boundary_delivered_pct: (run) =>
    run.boundaries.page_frames === 0 ? null : run.boundaries.delivered_pct,
  longest_miss_frames: (run) => run.delivery.longest_miss,
  repeated_frames: (run) => run.delivery.repeated,
  partial_frames: (run) => run.delivery.partial,
  timestamp_error_median_ms: (run) => run.timestamp_error_ms.median,
  timing_deviation_p95_ms: (run) => run.timing.deviation_ms.p95,
  timing_deviation_max_ms: (run) => run.timing.deviation_ms.max,
  pacing_error_frames: (run) => run.pacing.mean_error_frames,
  camera_stall_frames: (run) => run.floor.longest_stall_frames,
  camera_dropped_pct: (run) => run.floor.worst_window_dropped_pct,
  camera_hitch_ms_per_s: (run) => run.floor.hitch_ms_per_s,
  input_to_first_frame_median_ms: (run) => run.input_to_first_frame_ms.median,
  input_to_first_frame_max_ms: (run) => run.input_to_first_frame_ms.max,
  readable_pct: (run) => run.fidelity.readable_pct,
  overhead_camera_on_late_pct: (run) => run.overhead?.camera_on.late_pct ?? null,
  overhead_camera_off_late_pct: (run) => run.overhead?.camera_off.late_pct ?? null,
  overhead_camera_on_p95_ms: (run) => run.overhead?.camera_on.p95 ?? null,
  overhead_camera_off_p95_ms: (run) => run.overhead?.camera_off.p95 ?? null,
  out_of_order_frames: (run) => run.out_of_order.arrival,
  load_per_core: (run) =>
    run.load === null || run.load.cpus === 0
      ? null
      : round1((run.load.loadavg[0] ?? 0) / run.load.cpus),
};

const fixed = (value: number | null | undefined, digits = 1): string =>
  present(value) ? value.toFixed(digits) : '?';
const pctOf = (measure: Measure | undefined): string => `${fixed(measure?.median)}%`;

/** The worst over the runs of a camera floor's window counts, slot by slot. */
function worstWindows(floors: readonly CameraFloor[]): { slots: number; missed: number }[] {
  return FLOOR_WINDOW_SLOTS.map((slots) => ({
    slots,
    missed: Math.max(
      0,
      ...floors.map((floor) => floor.missed_in_window.find((w) => w.slots === slots)?.missed ?? 0),
    ),
  }));
}

/** The runs that measured a control of `kind` at a good score, of those that had one. */
function trusted(runs: readonly RunProfile[], kind: Control['kind']): Resolution['flash'] {
  const controls = runs.flatMap((run) => run.controls.filter((control) => control.kind === kind));
  if (controls.length === 0) {
    return null;
  }
  const good = GRADE_MIN.good / 100;
  return {
    measured: runs.filter((run) =>
      run.controls.some((control) => control.kind === kind && control.score >= good),
    ).length,
    runs: runs.filter((run) => run.controls.some((control) => control.kind === kind)).length,
  };
}

/** What a GUI profile's runs can resolve. */
export function guiResolution(
  runs: readonly RunProfile[],
  measures: Record<string, Measure>,
): Resolution {
  const latency = maxOf(runs.map((run) => run.timing.deviation_ms.p95));
  const stallErrors = runs.flatMap((run) =>
    run.controls
      .filter((control) => control.kind === 'hitch' && control.measured !== null)
      .map((control) => Math.abs(control.measured! - control.expected)),
  );
  const transitions = runs.flatMap((run) =>
    run.transitions.flatMap((each) =>
      [each.first_change_error_ms, each.settle_error_ms].filter(present).map(Math.abs),
    ),
  );
  return {
    latency_ms:
      latency === null ? null : round1(latency + (measures.timestamp_error_median_ms?.spread ?? 0)),
    stall_frames: maxOf(runs.map((run) => run.floor.longest_stall_frames)),
    stall_frames_median: stats(runs.map((run) => run.floor.longest_stall_frames)).median,
    missed_in_window: worstWindows(runs.map((run) => run.floor)),
    dropped_pct: maxOf(runs.map((run) => run.floor.worst_window_dropped_pct)),
    hitch_ms_per_s: maxOf(runs.map((run) => run.floor.hitch_ms_per_s)),
    stall_size_error_frames: stallErrors.length === 0 ? null : Math.max(...stallErrors),
    transition_ms: transitions.length === 0 ? null : round1(Math.max(...transitions)),
    flash: trusted(runs, 'flash'),
    shift: trusted(runs, 'shift'),
  };
}

const below = (quality: Quality, dimension: Dimension): DimensionScore | undefined => {
  const scored = quality.dimensions[dimension];
  return scored !== undefined && scored.score < GRADE_MIN.good ? scored : undefined;
};

/** The busiest run's machine, as words, when it was busy enough to explain a slow camera. */
function busy(runs: readonly RunProfile[]): string | null {
  const loads = runs
    .map((run) => run.load)
    .filter(present)
    .filter((load) => load.cpus > 0);
  const worst = loads.sort((a, b) => b.loadavg[0]! / b.cpus - a.loadavg[0]! / a.cpus)[0];
  return worst === undefined || (worst.loadavg[0] ?? 0) / worst.cpus < BUSY_LOAD_PER_CORE
    ? null
    : `the machine was busy: load ${fixed(worst.loadavg[0])} on ${String(worst.cpus)} cores`;
}

const REDUCE_LOAD = 'calibrate with less else running';
const SMALLER = 'try a smaller window or scale, so each frame costs the camera less';

/**
 * The likely causes of each dimension below good, chosen from the runs' evidence, and
 * what to try: short, in a person's words.
 */
export function guiCauses(
  quality: Quality,
  runs: readonly RunProfile[],
  measures: Record<string, Measure>,
  failed: readonly { run: number; reasons: string[] }[],
): Cause[] {
  const causes: Cause[] = [];
  const load = busy(runs);
  const add = (dimension: Dimension, cause: string, remedy: string): void => {
    causes.push({ dimension, cause, remedy });
  };
  const m = measures;
  if (below(quality, 'delivery') !== undefined) {
    const holds = m.hold_delivered_pct?.median ?? null;
    const boundaries = m.boundary_delivered_pct?.median ?? null;
    if (load !== null) {
      add('delivery', load, REDUCE_LOAD);
    }
    if (holds !== null && boundaries !== null && holds - boundaries >= 2) {
      add(
        'delivery',
        `the camera missed more frames while the driver sent input (${fixed(boundaries)}% delivered) than while it waited (${fixed(holds)}%)`,
        SMALLER,
      );
    } else {
      add(
        'delivery',
        `the camera missed frames even while the page was left alone (${pctOf(m.hold_delivered_pct)} delivered)`,
        `${SMALLER}, or try another backend`,
      );
    }
  }
  if (below(quality, 'timing') !== undefined) {
    add(
      'timing',
      `frames reached the camera up to ${fixed(m.timing_deviation_p95_ms?.median)} ms from their usual delay (p95)` +
        (load === null ? '' : `; ${load}`),
      load === null ? SMALLER : REDUCE_LOAD,
    );
  }
  if (below(quality, 'pacing') !== undefined) {
    const outOfOrder = maxOf(m.out_of_order_frames?.runs ?? []) ?? 0;
    if (outOfOrder > 0) {
      add(
        'pacing',
        `${String(outOfOrder)} frames arrived out of order`,
        'try another backend; its frames are measured in the order it numbered them',
      );
    }
    add(
      'pacing',
      `the camera's frame intervals were off by ${fixed(m.pacing_error_frames?.median, 2)} frames on average, so a late frame can read as a missed one`,
      load === null ? `${SMALLER}, or take more repeats` : REDUCE_LOAD,
    );
  }
  // A hitch the page drew longer than it was asked to: the machine ran the page's own
  // block long. Each control is scored against what the page drew, so this costs the
  // camera nothing, and it is named whatever the controls score, since it says the
  // machine was busy enough to stretch the page itself.
  for (const run of runs) {
    for (const control of run.controls) {
      if (
        control.kind === 'hitch' &&
        control.frame !== null &&
        control.expected !== control.injected
      ) {
        const own =
          run.load === null || run.load.cpus === 0
            ? ''
            : ` (load ${fixed(run.load.loadavg[0])} on ${String(run.load.cpus)} cores)`;
        add(
          'controls',
          `${control.cue} (run ${String(run.run)}): the page's own block ran ${String(control.expected)} frames, not the ${String(control.injected)} injected: the machine was busy${own}; scored against what the page drew, not against the camera`,
          REDUCE_LOAD,
        );
      }
    }
  }
  if (below(quality, 'controls') !== undefined) {
    const cues = [...new Set(runs.flatMap((run) => run.controls.map((control) => control.cue)))];
    for (const cue of cues) {
      const controls = runs.flatMap((run) =>
        run.controls.filter((control) => control.cue === cue).map((control) => ({ run, control })),
      );
      const weakest = [...controls].sort((a, b) => a.control.score - b.control.score)[0];
      if (weakest === undefined || weakest.control.score >= GRADE_MIN.good / 100) {
        continue;
      }
      const { control } = weakest;
      const at = `${cue} (run ${String(weakest.run.run)})`;
      if (
        control.kind === 'hitch' &&
        control.measured !== null &&
        control.measured > control.expected &&
        control.camera_measured === control.expected
      ) {
        add(
          'controls',
          `${at}: the analysers counted a ${String(control.expected)}-frame hitch as ${String(control.measured)}, though the camera's frames show it at its size (a known limit, vt-hhor)`,
          'read a stall’s size as up to a frame long',
        );
      } else if (control.kind === 'hitch' && control.note.includes('still window')) {
        add(
          'controls',
          `${at}: the display held so long the analysers took the page as still and measured no stall (a known limit, vt-i5hr)`,
          'read a long stall in a page that is otherwise still with care',
        );
      } else if (control.frame === null) {
        add('controls', `${at}: ${control.note}`, 'run the calibration again');
      } else if ((control.camera_missed ?? 0) > 0) {
        add(
          'controls',
          control.measured === null
            ? `${at}: the camera did not film the frames that show it`
            : `${at}: measured ${String(control.measured)} ${control.unit} of ${String(control.expected)}, with ${String(control.camera_missed)} of the page frames around it not filmed, which the size read includes`,
          load === null ? `${SMALLER}, or take more repeats` : REDUCE_LOAD,
        );
      } else {
        add(
          'controls',
          `${at}: measured ${control.measured === null ? 'nothing' : `${String(control.measured)} ${control.unit}`} of ${String(control.expected)}: ${control.note}`,
          'take more repeats; if it persists, try another backend',
        );
      }
    }
  }
  if (below(quality, 'fidelity') !== undefined) {
    add(
      'fidelity',
      `only ${pctOf(m.readable_pct)} of frames read: the rest were torn or blended`,
      'try another backend or camera format',
    );
  }
  if (below(quality, 'overhead') !== undefined) {
    add(
      'overhead',
      `the page drew ${pctOf(m.overhead_camera_on_late_pct)} of its frames late with the camera filming, ${pctOf(m.overhead_camera_off_late_pct)} without`,
      SMALLER,
    );
  }
  if (below(quality, 'stability') !== undefined) {
    add(
      'stability',
      `the runs' overall scores spread ${String(quality.spread ?? 0)} points` +
        (load === null ? '' : `; ${load}`),
      load === null ? 'take more repeats' : REDUCE_LOAD,
    );
  }
  for (const each of failed) {
    add(
      'stability',
      `run ${String(each.run)} could not be measured: ${each.reasons.join('; ')}`,
      'see that run’s take, and calibrate again',
    );
  }
  if (runs.length + failed.length < 2) {
    add('stability', 'one run has no noise floor', 'take two or more repeats (--repeats 3)');
  }
  return causes;
}

const list = (items: readonly string[]): string =>
  items.length <= 1 ? (items[0] ?? '') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)!}`;

/** One line for a GUI profile: its grade, what it can be trusted for, and what not. */
export function guiSummary(quality: Quality, resolution: Resolution): string {
  if (quality.grade === null) {
    return 'Not scored: no run could be measured.';
  }
  const trust: string[] = [];
  const not: string[] = [];
  const stall = resolution.stall_frames;
  if (stall !== null) {
    trust.push(`stalls of ${String(stall + 1)}+ frames`);
    if (stall > 0) {
      not.push(stall === 1 ? '1-frame stalls' : `stalls under ${String(stall + 1)} frames`);
    }
  }
  for (const [name, control] of [
    ['1-frame flashes', resolution.flash],
    ['layout shifts', resolution.shift],
  ] as const) {
    if (control === null) {
      continue;
    }
    if (control.measured === control.runs) {
      trust.push(name);
    } else {
      not.push(
        control.measured === 0
          ? name
          : `${name} (${String(control.measured)} of ${String(control.runs)} runs)`,
      );
    }
  }
  const grade = quality.grade.charAt(0).toUpperCase() + quality.grade.slice(1);
  const parts = [
    `${grade} (${fixed(quality.score, 0)})`,
    trust.length === 0 ? null : `trust ${list(trust)}`,
    resolution.latency_ms === null ? null : `latency to ±${fixed(resolution.latency_ms, 0)} ms`,
    not.length === 0 ? null : `not ${list(not)}`,
  ].filter(present);
  return `${parts[0]!}: ${parts.slice(1).join('; ')}.`;
}

/** The values each GUI dimension's score comes from, for a person. */
function guiValues(
  m: Record<string, Measure>,
  runs: readonly RunProfile[],
): Partial<Record<Dimension, string>> {
  const controls = runs.flatMap((run) => run.controls);
  const atSize = controls.filter((control) => control.score >= GRADE_MIN.good / 100).length;
  return {
    delivery: `${pctOf(m.delivered_pct)} of the page's frames; ${m.hold_delivered_pct?.median == null ? 'no holds' : `${pctOf(m.hold_delivered_pct)} in holds`}, ${m.boundary_delivered_pct?.median == null ? 'no steps' : `${pctOf(m.boundary_delivered_pct)} at steps`}`,
    timing: `p95 ${fixed(m.timing_deviation_p95_ms?.median)} ms from the median delay of ${fixed(m.timestamp_error_median_ms?.median)} ms`,
    pacing: `intervals off by ${fixed(m.pacing_error_frames?.median, 2)} frames on average`,
    controls: `${String(atSize)} of ${String(controls.length)} measured near their size`,
    fidelity: `${pctOf(m.readable_pct)} of frames read`,
    overhead: `late page frames ${pctOf(m.overhead_camera_on_late_pct)} with the camera, ${pctOf(m.overhead_camera_off_late_pct)} without`,
  };
}

/** Aggregate a GUI camera's runs into its profile. */
export function guiProfile(
  runs: readonly RunProfile[],
  about: {
    backend: string;
    camera: string;
    window: CalibrationProfile['window'];
    engine: string | null;
    /** Runs that could not be measured, and why. */
    failed: readonly { run: number; reasons: string[] }[];
  },
): CalibrationProfile<RunProfile> {
  const measures = Object.fromEntries(
    Object.entries(GUI_MEASURES).map(([name, of]) => [name, measureOf(runs.map(of))]),
  );
  const interval = measures.refresh_ms?.median ?? DEFAULT_PARAMETERS.expected_interval_ms;
  const quality = combine(
    runs.map(guiRunScores),
    guiValues(measures, runs),
    runs.length + about.failed.length,
  );
  const resolution = guiResolution(runs, measures);
  return {
    kind: 'vidtk.calibration',
    calibration_version: CALIBRATION_VERSION,
    backend: about.backend,
    camera: about.camera,
    window: about.window,
    engine: about.engine,
    repeats: runs.length + about.failed.length,
    expected_interval_ms: interval,
    refresh_hz: round1(1000 / interval),
    summary: guiSummary(quality, resolution),
    quality,
    resolution,
    causes: guiCauses(quality, runs, measures, about.failed),
    measures,
    failed_runs: [...about.failed],
    runs: [...runs],
  };
}

/** How a score moved between two profiles, against their noise. */
export type Drift = 'steady' | 'drifted' | 'changed';

export interface ScoreChange {
  /** A dimension, or `overall`. */
  name: Dimension | 'overall';
  before: number;
  after: number;
  /** The larger of the two profiles' spreads for it, at least `MIN_NOISE_POINTS`. */
  noise_floor: number;
  /**
   * Steady within the noise floor, drifted within twice it, changed past that: the
   * machine or the camera changed between the two.
   */
  drift: Drift;
}

const DRIFT_ORDER: readonly Drift[] = ['steady', 'drifted', 'changed'];

/**
 * Compare the profiles taken before and after a measurement run, score by score. A run
 * bracketed by two profiles that agree within their noise was measured on a machine and
 * camera that held steady. A profile of one run has no spread of its own, so its floor is
 * `MIN_NOISE_POINTS`; bracket with profiles of two runs or more. Stability is not compared:
 * it is the runs' spread itself, which already sets each score's noise floor, and has no
 * spread of its own to be judged against.
 */
export function compareProfiles(
  before: Pick<ProfileSummary, 'quality'>,
  after: Pick<ProfileSummary, 'quality'>,
): { drift: Drift; changes: ScoreChange[] } {
  const changes: ScoreChange[] = [];
  const add = (
    name: ScoreChange['name'],
    a: { score: number | null; spread: number | null } | undefined,
    b: { score: number | null; spread: number | null } | undefined,
  ): void => {
    if (a?.score == null || b?.score == null) {
      return;
    }
    const floor = Math.max(a.spread ?? 0, b.spread ?? 0, MIN_NOISE_POINTS);
    const change = Math.abs(a.score - b.score);
    changes.push({
      name,
      before: a.score,
      after: b.score,
      noise_floor: floor,
      drift: change <= floor ? 'steady' : change <= 2 * floor ? 'drifted' : 'changed',
    });
  };
  add('overall', before.quality, after.quality);
  for (const dimension of DIMENSIONS.filter((name) => name !== 'stability')) {
    add(dimension, before.quality.dimensions[dimension], after.quality.dimensions[dimension]);
  }
  const worst = Math.max(0, ...changes.map((change) => DRIFT_ORDER.indexOf(change.drift)));
  return { drift: DRIFT_ORDER[worst]!, changes };
}

/**
 * A minimum quality (`vidtk calibrate --min-quality`): a score out of 100, a grade (its
 * least score), or `<dimension>=` either; null when the text is none of these.
 */
export function parseMinQuality(
  text: string,
): { dimension: Dimension | 'overall'; score: number } | null {
  const [left, right] = text.includes('=') ? text.split('=', 2) : ['overall', text];
  const dimension = left!.trim();
  const value = right!.trim().toLowerCase();
  if (dimension !== 'overall' && !(DIMENSIONS as readonly string[]).includes(dimension)) {
    return null;
  }
  const score = (GRADES as readonly string[]).includes(value)
    ? GRADE_MIN[value as Grade]
    : /^\d+(?:\.\d+)?$/.test(value)
      ? Number(value)
      : Number.NaN;
  return Number.isFinite(score) && score <= 100
    ? { dimension: dimension as Dimension | 'overall', score }
    : null;
}

const DimensionSchema = z.looseObject({
  score: z.number(),
  gap: z.number(),
  grade: z.enum(GRADES),
  weight: z.number(),
  runs: z.array(z.number().nullable()),
  spread: z.number().nullable(),
  value: z.string(),
});

/** The profile fields a reader needs, checked when `calibration.json` is read back. */
export const ProfileSchema = z.looseObject({
  kind: z.literal('vidtk.calibration'),
  calibration_version: z.literal(CALIBRATION_VERSION),
  backend: z.string(),
  camera: z.string(),
  repeats: z.number().int(),
  expected_interval_ms: z.number().positive(),
  summary: z.string(),
  quality: z.looseObject({
    score: z.number().nullable(),
    gap: z.number().nullable(),
    grade: z.enum(GRADES).nullable(),
    runs: z.array(z.number().nullable()),
    spread: z.number().nullable(),
    dimensions: z.record(z.string(), DimensionSchema),
  }),
  resolution: z.looseObject({
    latency_ms: z.number().nullable(),
    stall_frames: z.number().nullable(),
    missed_in_window: z.array(z.object({ slots: z.number(), missed: z.number() })),
    dropped_pct: z.number().nullable(),
    hitch_ms_per_s: z.number().nullable(),
  }),
  causes: z.array(z.object({ dimension: z.string(), cause: z.string(), remedy: z.string() })),
});
export type ProfileSummary = z.infer<typeof ProfileSchema>;

/** A profile's dimensions below good, weakest first, as `name score grade`. */
export function weakDimensions(
  quality: ProfileSummary['quality'],
): { name: string; score: number; grade: Grade }[] {
  return Object.entries(quality.dimensions)
    .filter(([, scored]) => scored.score < GRADE_MIN.good)
    .map(([name, scored]) => ({ name, score: scored.score, grade: scored.grade }))
    .sort((a, b) => a.score - b.score);
}
