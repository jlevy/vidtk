/**
 * The measured frames as lines of text: a summary of the take, and each step's latencies,
 * pacing, flashes, and blank frames. `vidtk audit` prints them under each step; the
 * numbers are advisory, so the lines judge nothing.
 */

import type { Metrics } from './take.js';
import { type Box, DROP_WINDOW_MS, type StepMetrics } from './analyse.js';
import type { Resolution } from './quality.js';

const ms = (value: number): string => `${String(Math.round(value))} ms`;
const box = (b: Box): string =>
  `${String(Math.round(b.x))},${String(Math.round(b.y))} ${String(Math.round(b.w))}x${String(Math.round(b.h))}`;
const plural = (count: number, one: string, many = `${one}s`): string =>
  `${String(count)} ${count === 1 ? one : many}`;

/** One line about the whole take's measurement. */
export function metricsSummary(metrics: Metrics): string {
  const { grid, steps } = metrics;
  const flashes = steps.reduce((sum, step) => sum + step.flashes.length, 0);
  const blanks = steps.reduce((sum, step) => sum + step.blanks.length, 0);
  const missed = steps.reduce((sum, step) => sum + (step.pacing?.missed_frames ?? 0), 0);
  return (
    `frames (advisory): ${plural(metrics.frames, 'frame')} at ${String(grid.cell_css)} CSS px a cell ` +
    `(${String(grid.width)}x${String(grid.height)}); ${plural(flashes, 'flash', 'flashes')}, ` +
    `${plural(blanks, 'blank frame')}, ${plural(missed, 'frame')} missed in motion` +
    (metrics.reordered === 0
      ? ''
      : `; ${plural(metrics.reordered, 'frame')} out of the camera's order, measured in it`)
  );
}

/** What a step's anchor was, as the frames line names it. */
const ANCHOR: Record<StepMetrics['anchor'], string> = {
  input: 'the first input',
  pointer: 'the first pointer move',
  begin: 'the step began',
};

/** A value no larger than the camera's resolution for it reads as below resolution. */
const BELOW = 'below resolution';
const resolved = (value: number, floor: number | null | undefined, text: string): string =>
  floor != null && value <= floor ? BELOW : text;

/** The resolution fields a step's metrics are read against. */
type StepResolution = Pick<
  Resolution,
  'latency_ms' | 'stall_frames' | 'missed_in_window' | 'dropped_pct' | 'hitch_ms_per_s'
>;

/**
 * The most frames the camera alone made look missed in a window of at least `slots` page
 * frames (the smallest it counted that is no shorter), or null past its longest window.
 */
function cameraMissed(resolution: StepResolution, slots: number): number | null {
  const window = resolution.missed_in_window.find((each) => each.slots >= slots);
  return window?.missed ?? null;
}

/**
 * A step's measured frames, each line indented to sit under the step's own line. Every
 * time on the frames line counts from the step's anchor, the page's own included. With a
 * camera's resolution (`vidtk audit --calibration`), a metric the camera's own error
 * could make reads "below resolution", each compared like with like: a latency with the
 * capture times' spread; a step's pacing as a whole, when its longest stall is no longer
 * than any the camera made alone and it missed no more frames than the camera alone made
 * look missed in a window of the step's length; and its dropped percentage and hitch
 * rate, which are averages, only over a step of at least `DROP_WINDOW_MS` of motion.
 */
export function stepMetricLines(
  step: StepMetrics,
  indent = '     ',
  resolution: StepResolution | null = null,
  interval_ms: number | null = null,
): string[] {
  const r = resolution;
  const lines: string[] = [];
  const from = `frames after ${ANCHOR[step.anchor]}`;
  if (step.first_change_ms === null || step.settle_ms === null) {
    lines.push(`${from}: no change in ${plural(step.frames, 'frame')}`);
  } else {
    const page = [
      step.page?.ready_ms == null ? null : `ready ${ms(step.page.ready_ms)}`,
      step.page?.still_ms == null ? null : `still ${ms(step.page.still_ms)}`,
    ].filter((part) => part !== null);
    lines.push(
      `${from}: first change ${resolved(step.first_change_ms, r?.latency_ms, ms(step.first_change_ms))}, ` +
        `settle ${resolved(step.settle_ms, r?.latency_ms, ms(step.settle_ms))}${step.settled ? '' : ' (unconfirmed)'}` +
        (page.length === 0 ? '' : `; page ${page.join(', ')}`),
    );
  }
  const pacing = step.pacing;
  if (pacing !== null) {
    const changes = `pacing: ${plural(pacing.intervals_ms.length + pacing.runs, 'change')} over ${ms(pacing.motion_ms)}`;
    // The step's page frames: each interval, and each frame it missed.
    const slots = pacing.intervals_ms.length + pacing.missed_frames;
    const stallFrames =
      interval_ms === null
        ? null
        : Math.max(0, Math.round(pacing.longest_stall_ms / interval_ms) - 1);
    const cameraAlone = r === null ? null : cameraMissed(r, slots);
    const long = pacing.motion_ms >= DROP_WINDOW_MS;
    if (
      r !== null &&
      pacing.missed_frames > 0 &&
      stallFrames !== null &&
      r.stall_frames !== null &&
      stallFrames <= r.stall_frames &&
      cameraAlone !== null &&
      pacing.missed_frames <= cameraAlone
    ) {
      lines.push(
        `${changes}, ${plural(pacing.missed_frames, 'frame')} missed: ${BELOW}, ` +
          `the camera alone made ${String(cameraAlone)} look missed in ${String(slots)}`,
      );
    } else {
      const dropped =
        r !== null && long && r.dropped_pct !== null && pacing.dropped_pct.worst <= r.dropped_pct
          ? BELOW
          : `${String(pacing.dropped_pct.worst)}% worst, ${String(pacing.dropped_pct.p95)}% p95`;
      lines.push(
        `${changes}, longest stall ${ms(pacing.longest_stall_ms)}, ` +
          `${plural(pacing.missed_frames, 'frame')} missed, ` +
          `hitch ${resolved(long ? pacing.hitch_ms_per_s : Number.POSITIVE_INFINITY, r?.hitch_ms_per_s, `${String(Math.round(pacing.hitch_ms_per_s))} ms/s`)}, ` +
          `dropped ${dropped}`,
      );
    }
  }
  for (const flash of step.flashes) {
    lines.push(
      `flash at ${ms(flash.at_ms)} for ${ms(flash.shown_ms)} (${plural(flash.frames, 'frame')}) in ${box(flash.box)}`,
    );
  }
  for (const blank of step.blanks) {
    lines.push(
      `blank at ${ms(blank.at_ms)} for ${ms(blank.shown_ms)} (${plural(blank.frames, 'frame')}), value ${String(blank.value)}`,
    );
  }
  if (step.later_changes > 0) {
    lines.push(`${plural(step.later_changes, 'later change')} after the transition`);
  }
  return lines.map((line) => `${indent}${line}`);
}
