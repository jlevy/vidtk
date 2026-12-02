/**
 * How evenly a camera delivered frames through a transition, for comparing cameras: the
 * frames that arrived in a window after each named step began, the largest gap between
 * them, and how many frames a display at the output rate would have shown that the camera
 * missed. From Metabrowser's gui-demo (`core/cadence.mjs`), where the window was its
 * navigation pane's slide; the steps and the window are now arguments.
 */

import { ofKind, type TrackRecord } from './track.js';

/** The output frame interval the cadence is judged against, in seconds. */
export const FRAME_S = 1 / 60;
/**
 * gui-demo's window: a 180 ms slide (Metabrowser's `--motion-reveal`) and two frames to
 * land.
 */
export const SLIDE_WINDOW_S = 0.18 + 2 * FRAME_S;
/** gui-demo's transitions scenario labels the two steps that slide its pane. */
export const SLIDE_STEPS: readonly string[] = ['hide', 'show'];

export interface Cadence {
  step: string;
  frames: number;
  fps: number;
  largest_gap_ms: number;
  missed_frames: number;
}

const round = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * A camera's cadence over the window after each labelled step begins: frames delivered,
 * the largest gap, and the most frames missed at `frameSeconds` apart in the window.
 */
export function stepCadence(
  records: readonly TrackRecord[],
  labels: readonly string[] = SLIDE_STEPS,
  windowSeconds: number = SLIDE_WINDOW_S,
  frameSeconds: number = FRAME_S,
): Cadence[] {
  const frames = ofKind(records, 'frame').map((frame) => frame.t);
  const begins = ofKind(records, 'step').filter((step) => step.phase === 'begin');
  return labels.map((label) => {
    const begin = begins.find((step) => step.label === label);
    if (begin === undefined) {
      throw new Error(`the take has no step labelled ${label}`);
    }
    const t0 = begin.t;
    const t1 = t0 + windowSeconds;
    const inWindow = frames.filter((t) => t >= t0 && t <= t1);
    const times = [t0, ...inWindow, t1];
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    const missed = gaps.reduce(
      (sum, gap) => sum + Math.max(0, Math.round(gap / frameSeconds) - 1),
      0,
    );
    return {
      step: label,
      frames: inWindow.length,
      fps: round(inWindow.length / windowSeconds),
      largest_gap_ms: round(Math.max(...gaps) * 1000),
      missed_frames: missed,
    };
  });
}
