/**
 * Size budgets: `video.<profile>.max_bytes` caps a delivery. Going over warns rather than
 * fails, since only the user can trade smoothness, sharpness, or fidelity for size, and
 * names the knobs in the order that costs least: frame rate first (a demo of mostly
 * still UI loses little), then width, then quality.
 */

import { statSync } from 'node:fs';
import type { ProfileName } from '../core/profiles.js';

/** Each delivery's knobs, cheapest first. */
export const SIZE_KNOBS: Record<Exclude<ProfileName, 'master'>, readonly string[]> = {
  web: ['video.web.fps', 'video.web.scale', 'video.web.crf'],
  gif: ['video.gif.fps', 'video.gif.width', 'video.gif.colors'],
  webp: ['video.webp.fps', 'video.webp.width', 'video.webp.quality'],
};

export interface Budget {
  bytes: number;
  max_bytes: number | null;
  /** Set only when the delivery is over its budget. */
  advice: string | null;
}

/** A size in the units budgets are written in. */
export function formatBytes(bytes: number): string {
  return bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${(bytes / 1e3).toFixed(0)} KB`;
}

export function overBudgetAdvice(
  profile: Exclude<ProfileName, 'master'>,
  bytes: number,
  maxBytes: number,
): string {
  const [first, second, third] = SIZE_KNOBS[profile];
  return (
    `${formatBytes(bytes)} is over its ${formatBytes(maxBytes)} budget: lower ${first!} first, ` +
    `then ${second!}, then ${third!} (docs/encoding-guide.md)`
  );
}

/** A delivery's size against its budget; `maxBytes` null means none is set. */
export function budget(file: string, profile: ProfileName, maxBytes: number | null): Budget {
  const bytes = statSync(file).size;
  const over = profile !== 'master' && maxBytes !== null && bytes > maxBytes;
  return {
    bytes,
    max_bytes: maxBytes,
    advice: over ? overBudgetAdvice(profile, bytes, maxBytes) : null,
  };
}
