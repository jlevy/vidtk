/** Observable controls on a known GUI take and their applicability to another capture. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { GUI_BACKENDS } from '../backends/camera.js';
import { readTrack } from '../core/track.js';
import { readTakeReceipt, type TakeReceiptSummary } from '../gui/receipt.js';
import { measureTake } from './take.js';

export const CALIBRATION_TITLE = 'vidtk capture controls v1';
export const CALIBRATION_FILE = 'calibration.json';
export const CONTROL_TAKE = 'control.take';
const MIN_MOTION_CHANGES = 3;

const captureFields = {
  backend: z.enum(GUI_BACKENDS),
  camera: z.object({
    name: z.string().min(1),
    real_time: z.literal(true),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    backing_scale: z.number().positive().optional(),
  }),
  window: z.object({
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    scale: z.number().positive(),
    theme: z.string(),
  }),
};
const CaptureSchema = z.object({
  ...captureFields,
  engine: z.string().min(1),
  platform: z.string().min(1),
  requested_fps: z.number().int().positive(),
  main_thread_animations: z.boolean(),
  host: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});
const CaptureReceipt = z.object({
  ...captureFields,
  tools: z.record(z.string(), z.string()),
  machine: z.object({ platform: z.string() }),
});

const CalibrationSchema = z.object({
  kind: z.literal('vidtk.calibration'),
  version: z.literal(1),
  status: z.enum(['ready', 'incomplete', 'failed']),
  capture: CaptureSchema.nullable(),
  frames: z.number().int().nonnegative(),
  motion_changes: z.number().int().nonnegative().nullable(),
  blank_ms: z.number().nonnegative().nullable(),
  reasons: z.array(z.string()),
});
export type Calibration = z.infer<typeof CalibrationSchema>;

function capture(receipt: TakeReceiptSummary): Calibration['capture'] {
  const parsed = CaptureReceipt.safeParse(receipt);
  if (!parsed.success) {
    return null;
  }
  const { backend, camera, window, tools, machine } = parsed.data;
  const engine = tools[backend === 'chrome' ? 'chrome' : 'engine'];
  const identity = CaptureSchema.safeParse({
    backend,
    camera,
    window,
    engine,
    platform: machine.platform,
    requested_fps: receipt.settings['video.camera.fps']?.value,
    main_thread_animations: receipt.settings['video.camera.main_thread_animations']?.value,
    host:
      backend === 'macos' && receipt.settings['macos.host']?.value != null
        ? receipt.capture_host
        : (receipt.capture_host ?? null),
  });
  return identity.success ? identity.data : null;
}

export function failedCalibration(reasons: string[]): Calibration {
  return {
    kind: 'vidtk.calibration',
    version: 1,
    status: 'failed',
    capture: null,
    frames: 0,
    motion_changes: null,
    blank_ms: null,
    reasons,
  };
}

/** Check only these known controls. The ordinary audit keeps its own raw metrics. */
export function inspectCalibration(dir: string): Calibration {
  try {
    const take = join(dir, CONTROL_TAKE);
    const receipt = readTakeReceipt(take);
    if (receipt.title !== CALIBRATION_TITLE) {
      return failedCalibration(['the take is not from this calibration workload']);
    }
    if (!receipt.ok) {
      return failedCalibration(['the calibration capture failed', ...receipt.failures]);
    }
    const identity = capture(receipt);
    const metrics = measureTake(take, readTrack(join(take, 'track.jsonl')));
    if (metrics === null || identity === null) {
      return failedCalibration(['the take has no measurable frames or real-time capture details']);
    }
    const motion = metrics.steps.find((step) => step.label === 'key m')?.changes ?? 0;
    const blanks = metrics.steps.find((step) => step.label === 'key b')?.blanks ?? [];
    const blank = blanks.reduce((longest, sample) => Math.max(longest, sample.shown_ms), 0);
    const reasons = [
      ...(motion < MIN_MOTION_CHANGES
        ? ['too few changes from the motion control reached the audit']
        : []),
      ...(blank === 0 ? ['the audit did not observe the blank control'] : []),
    ];
    return {
      ...failedCalibration(reasons),
      status: reasons.length === 0 ? 'ready' : 'incomplete',
      capture: identity,
      frames: metrics.frames,
      motion_changes: motion,
      blank_ms: blank === 0 ? null : blank,
    };
  } catch (error) {
    return failedCalibration([error instanceof Error ? error.message : String(error)]);
  }
}

export function calibrationProblems(
  profile: Calibration,
  receipt: TakeReceiptSummary,
  measured: boolean,
): string[] {
  const identity = capture(receipt);
  const reference = profile.capture;
  if (
    profile.status !== 'ready' ||
    profile.reasons.length > 0 ||
    reference === null ||
    profile.motion_changes === null ||
    profile.motion_changes < MIN_MOTION_CHANGES ||
    profile.blank_ms === null ||
    profile.blank_ms <= 0 ||
    profile.frames === 0
  ) {
    return ['the calibration did not observe both controls', ...profile.reasons];
  }
  if (!receipt.ok || !measured || identity === null) {
    return [
      'the app take did not produce a complete, measurable real-time capture',
      ...receipt.failures,
    ];
  }
  return (Object.keys(reference) as (keyof typeof reference)[])
    .filter((key) => !isDeepStrictEqual(reference[key], identity[key]))
    .map((key) => `${key} differs from the calibration capture`);
}

/** An unreadable profile leaves the app's ordinary audit available. */
export function checkCalibration(file: string, receipt: TakeReceiptSummary, measured: boolean) {
  let profile: Calibration;
  try {
    profile = CalibrationSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return { file, matched: false, problems: [`cannot read a calibration report from ${file}`] };
  }
  const problems = calibrationProblems(profile, receipt, measured);
  return { file, matched: problems.length === 0, problems };
}
