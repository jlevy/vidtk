/**
 * Channel limits: the longest video a channel takes (`limits.max_seconds`) and the shapes
 * it accepts (`limits.aspect`). As with a size budget, a video outside them is still
 * made, with a warning that names what to change, since only the user can choose what to
 * cut: the take's steps and holds for its length, the terminal's columns and rows for its
 * shape.
 */

import type { Settings } from '../core/settings.js';

/** What a limit is checked on: the master's size in pixels, frame count, and rate. */
export interface Extent {
  width: number;
  height: number;
  frames: number;
  fps: number;
}

/** A width-over-height ratio as people write it, such as `2.39:1` or `1:2.39`. */
export function formatAspect(ratio: number): string {
  const round = (n: number): string => String(Math.round(n * 100) / 100);
  return ratio >= 1 ? `${round(ratio)}:1` : `1:${round(1 / ratio)}`;
}

/** One warning for each limit the video is outside; none when it fits or none is set. */
export function limitWarnings(extent: Extent, limits: Settings['limits']): string[] {
  const warnings: string[] = [];
  const seconds = extent.frames / extent.fps;
  if (limits.max_seconds !== null && seconds > limits.max_seconds) {
    warnings.push(
      `it runs ${seconds.toFixed(1)} s, over limits.max_seconds (${String(limits.max_seconds)} s): ` +
        'shorten the take, dropping a step or a hold',
    );
  }
  if (limits.aspect !== null) {
    const ratio = extent.width / extent.height;
    const [narrowest, widest] = limits.aspect;
    if (ratio > widest || ratio < narrowest) {
      warnings.push(
        `its shape is ${formatAspect(ratio)}, outside limits.aspect ` +
          `(${formatAspect(narrowest)} to ${formatAspect(widest)}): ` +
          (ratio > widest
            ? 'use fewer terminal.cols or more terminal.rows'
            : 'use more terminal.cols or fewer terminal.rows'),
      );
    }
  }
  return warnings;
}
