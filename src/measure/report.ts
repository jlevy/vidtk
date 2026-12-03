/**
 * The measured frames as lines of text: a summary of the take, and each step's latencies,
 * pacing, flashes, and blank frames. `vidtk audit` prints them under each step; the
 * numbers are advisory, so the lines judge nothing.
 */

import type { Metrics } from './take.js';
import type { Box, StepMetrics } from './analyse.js';
import type { Resolution } from './calibration.js';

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

/**
 * A step's measured frames, each line indented to sit under the step's own line. Every
 * time on the frames line counts from the step's anchor, the page's own included. With a
 * camera's resolution (`vidtk audit --calibration`), a metric no larger than it, which
 * the camera's own noise could make, reads "below resolution".
 */
export function stepMetricLines(
  step: StepMetrics,
  indent = '     ',
  resolution: Resolution | null = null,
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
    lines.push(
      `pacing: ${plural(pacing.intervals_ms.length + pacing.runs, 'change')} over ${ms(pacing.motion_ms)}, ` +
        `longest stall ${resolved(interval_ms === null ? Number.POSITIVE_INFINITY : Math.round(pacing.longest_stall_ms / interval_ms) - 1, r?.stall_frames, ms(pacing.longest_stall_ms))}, ` +
        `${plural(pacing.missed_frames, 'frame')} missed, ` +
        `hitch ${resolved(pacing.hitch_ms_per_s, r?.hitch_ms_per_s, `${String(Math.round(pacing.hitch_ms_per_s))} ms/s`)}, ` +
        `dropped ${resolved(pacing.dropped_pct.worst, r?.dropped_pct, `${String(pacing.dropped_pct.worst)}% worst`)}, ${String(pacing.dropped_pct.p95)}% p95`,
    );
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
