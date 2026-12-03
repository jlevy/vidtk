/**
 * Channel limits: the longest video a channel takes (`limits.max_seconds`), the shapes it
 * accepts (`limits.aspect`), and the largest frame (`limits.max_width`,
 * `limits.max_height`). As with a size budget, a video outside them is still made, with a
 * warning that names what to change, since only the user can choose what to cut: the
 * take's steps and holds for its length, the terminal's columns and rows for its shape,
 * and the delivery's scale or width, or the terminal's size, for its frame.
 */

import type { ProfileName } from '../core/profiles.js';
import type { Settings } from '../core/settings.js';

/** What a limit is checked on: the master's size in pixels, frame count, and rate. */
export interface Extent {
  width: number;
  height: number;
  frames: number;
  fps: number;
}

/**
 * The setting that sets a delivery's frame size: a scale for the videos that keep the
 * capture's pixel grid, a width for the others. The master is no delivery.
 */
const SIZE_KNOB: Record<Exclude<ProfileName, 'master'>, string> = {
  web: 'video.web.scale',
  webm: 'video.webm.scale',
  gif: 'video.gif.width',
  webp: 'video.webp.width',
  still: 'video.still.width',
};

/**
 * One warning for each side of a delivery's frame over its limit; none when it fits, none
 * is set, or the frame's size is unknown (no ffprobe).
 */
export function sizeWarnings(
  size: { width?: number; height?: number },
  limits: Pick<Settings['limits'], 'max_width' | 'max_height'>,
  profile: ProfileName,
): string[] {
  if (profile === 'master' || size.width === undefined || size.height === undefined) {
    return [];
  }
  const frame = `${String(size.width)}x${String(size.height)} px`;
  const sides = [
    ['max_width', size.width, limits.max_width, 'terminal.cols'],
    ['max_height', size.height, limits.max_height, 'terminal.rows'],
  ] as const;
  return sides.flatMap(([key, pixels, limit, terminal]) =>
    limit !== null && pixels > limit
      ? [
          `it is ${frame}, over limits.${key} (${String(limit)} px): ` +
            `lower ${SIZE_KNOB[profile]}, or use fewer ${terminal}`,
        ]
      : [],
  );
}

/** A width-over-height ratio as people write it, such as `2.39:1` or `1:2.39`. */
export function formatAspect(ratio: number): string {
  const round = (n: number): string => String(Math.round(n * 100) / 100);
  return ratio >= 1 ? `${round(ratio)}:1` : `1:${round(1 / ratio)}`;
}

/** One warning for each limit the video is outside; none when it fits or none is set. */
export function limitWarnings(
  extent: Extent,
  limits: Pick<Settings['limits'], 'max_seconds' | 'aspect'>,
): string[] {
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
