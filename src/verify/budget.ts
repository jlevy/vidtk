/**
 * Size budgets: `video.<profile>.max_bytes` caps a delivery. Going over warns rather than
 * fails, since only the user can trade smoothness, sharpness, or fidelity for size, and
 * names what to change in the order that costs least: frame rate first (a demo of mostly
 * still UI loses little), then width, then the take's length, and quality last.
 */

import { statSync } from 'node:fs';
import type { ProfileName } from '../core/profiles.js';

/** The deliveries a budget applies to. */
export type BudgetedProfile = 'web' | 'gif' | 'webp' | 'webm';

/** Each delivery's knobs: frame rate, width, and quality, the order to turn them. */
export const SIZE_KNOBS: Record<BudgetedProfile, readonly [string, string, string]> = {
  web: ['video.web.fps', 'video.web.scale', 'video.web.crf'],
  gif: ['video.gif.fps', 'video.gif.width', 'video.gif.colors'],
  webp: ['video.webp.fps', 'video.webp.width', 'video.webp.quality'],
  webm: ['video.webm.fps', 'video.webm.scale', 'video.webm.crf'],
};

/**
 * Which way each quality knob turns for a smaller file: a higher CRF is a smaller file,
 * as fewer GIF colours and a lower WebP quality are.
 */
const SMALLER_QUALITY: Record<BudgetedProfile, 'raise' | 'lower'> = {
  web: 'raise',
  gif: 'lower',
  webp: 'lower',
  webm: 'raise',
};

const budgeted = (profile: ProfileName): profile is BudgetedProfile => profile in SIZE_KNOBS;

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
  profile: BudgetedProfile,
  bytes: number,
  maxBytes: number,
): string {
  const [rate, width, quality] = SIZE_KNOBS[profile];
  return (
    `${formatBytes(bytes)} is over its ${formatBytes(maxBytes)} budget: lower ${rate} first, ` +
    `then ${width}, then shorten the take, and ${SMALLER_QUALITY[profile]} ${quality} last ` +
    '(vidtk guide encoding)'
  );
}

/** A delivery's size against its budget; `maxBytes` null means none is set. */
export function budget(file: string, profile: ProfileName, maxBytes: number | null): Budget {
  const bytes = statSync(file).size;
  return {
    bytes,
    max_bytes: maxBytes,
    advice:
      budgeted(profile) && maxBytes !== null && bytes > maxBytes
        ? overBudgetAdvice(profile, bytes, maxBytes)
        : null,
  };
}
