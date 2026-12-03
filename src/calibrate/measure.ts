/**
 * Measure a calibration directory (src/calibrate/film.ts): read each run's take and the
 * page's snapshot, read every kept frame at `ANALYSIS_SCALE` (src/measure/rgb.ts), and
 * profile the runs (src/measure/calibration.ts).
 *
 * Each frame is read once, as RGB: its barcode, colour bar, and marker are read from it,
 * and its luma, one pixel a cell, is the frame analysers' input for the controls. That
 * luma is BT.601 from the decoded RGB, where `vidtk audit` has ffmpeg convert to gray; the
 * two agree to within a few levels of 255, well inside the analysers' change threshold.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CliError, EXIT_CHECK_FAILED } from '../core/errors.js';
import { ofKind, readTrack, type TrackRecord } from '../core/track.js';
import type { FrameSequence, LumaFrame } from '../measure/analyse.js';
import { luma, readFrame } from '../measure/barcode.js';
import {
  ANALYSIS_SCALE,
  CALIBRATION_VERSION,
  type DecodedFrame,
  decodeFrame,
  profileRun,
  type RunProfile,
  type Snapshot,
  SnapshotSchema,
} from '../measure/calibration.js';
import {
  type CalibrationProfile,
  guiProfile,
  ProfileSchema,
  type ProfileSummary,
} from '../measure/quality.js';
import { CELL_CSS_PX } from '../measure/decode.js';
import { eachRgbFrame } from '../measure/rgb.js';
import { runFiles } from './film.js';

/** The run numbers a calibration directory holds, in order. */
export function runsIn(dir: string): number[] {
  return readdirSync(dir)
    .map((name) => /^run-(\d+)\.take$/.exec(name)?.[1])
    .filter((run): run is string => run !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

/** A run's snapshot, checked. */
export function readSnapshot(file: string): Snapshot {
  const parsed = SnapshotSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `${file}: not a calibration snapshot (${issue?.path.join('.') ?? ''} ${issue?.message ?? ''})`,
    );
  }
  return parsed.data;
}

const numberAt = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** Read a take's kept frames: what each says, and its luma for the analysers. */
export async function readTakeFrames(
  takeDir: string,
  records: readonly TrackRecord[],
  snapshot: Snapshot,
): Promise<{ decoded: DecodedFrame[]; sequence: FrameSequence }> {
  const frames = ofKind(records, 'frame');
  const { viewport } = snapshot.geometry;
  const size = {
    width: Math.round(viewport.w * ANALYSIS_SCALE),
    height: Math.round(viewport.h * ANALYSIS_SCALE),
  };
  const decoded: DecodedFrame[] = [];
  const lumas: LumaFrame[] = [];
  await eachRgbFrame(
    join(takeDir, 'frames'),
    frames.map((frame) => frame.file),
    size,
    (image, i) => {
      const frame = frames[i]!;
      const place = { t_ms: frame.t * 1000, index: numberAt((frame as { index?: unknown }).index) };
      decoded.push(
        decodeFrame(
          readFrame(image, ANALYSIS_SCALE, snapshot.constants, viewport.h),
          place,
          snapshot,
        ),
      );
      const cells = new Uint8Array(size.width * size.height);
      for (let p = 0; p < cells.length; p++) {
        cells[p] = Math.round(
          luma(image.data[p * 3]!, image.data[p * 3 + 1]!, image.data[p * 3 + 2]!),
        );
      }
      lumas.push({ ...place, luma: cells });
    },
  );
  return {
    decoded,
    // One image pixel at ANALYSIS_SCALE is one analysis cell of CELL_CSS_PX.
    sequence: { ...size, cell_css: 1 / ANALYSIS_SCALE, frames: lumas },
  };
}

if (1 / ANALYSIS_SCALE !== CELL_CSS_PX) {
  throw new Error('ANALYSIS_SCALE must make one image pixel one analysis cell');
}

/** Profile one run of a calibration directory. */
export async function measureRun(dir: string, run: number): Promise<RunProfile> {
  const on = runFiles(dir, run, 'on');
  const off = runFiles(dir, run, 'off');
  const snapshot = readSnapshot(on.record);
  const records = readTrack(join(on.take, 'track.jsonl'));
  const { decoded, sequence } = await readTakeFrames(on.take, records, snapshot);
  const offTaken = existsSync(off.record) && existsSync(join(off.take, 'track.jsonl'));
  return profileRun({
    run,
    snapshot,
    records,
    decoded,
    sequence,
    off: offTaken
      ? { snapshot: readSnapshot(off.record), records: readTrack(join(off.take, 'track.jsonl')) }
      : null,
  });
}

/** The receipt fields a profile records about how its runs were filmed. */
const FilmedSchema = z.looseObject({
  ok: z.boolean(),
  failures: z.array(z.string()),
  backend: z.string(),
  camera: z.looseObject({ name: z.string() }),
  window: z.looseObject({ width: z.number(), height: z.number(), scale: z.number() }),
  tools: z.record(z.string(), z.string()).default({}),
});
type Filmed = z.infer<typeof FilmedSchema>;

/** A take's receipt as the profile reads it, or why it cannot be read. */
function readFilmed(takeDir: string): Filmed | string {
  const file = join(takeDir, 'receipt.json');
  if (!existsSync(file)) {
    return existsSync(takeDir) ? 'its take has no receipt: it did not finish' : 'it has no take';
  }
  const parsed = FilmedSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  return parsed.success
    ? parsed.data
    : `its receipt is not a GUI take's (${parsed.error.issues[0]?.message ?? ''})`;
}

/**
 * Profile the runs of a calibration directory: `runs`, or every run it holds. Each run
 * is measured in turn, so one run's frames are in memory at a time. A run that cannot be
 * measured (no take, no page record, frames that do not read) is recorded as failed,
 * with `errors` that kept it from filming; only a directory with no run measured fails.
 */
export async function profileCalibration(
  dir: string,
  runs: readonly number[] = runsIn(dir),
  log: (line: string) => void = () => undefined,
  errors: ReadonlyMap<number, readonly string[]> = new Map(),
): Promise<CalibrationProfile<RunProfile>> {
  if (runs.length === 0) {
    throw new CliError(`${dir} holds no calibration runs (run-<n>.take)`);
  }
  const profiles: RunProfile[] = [];
  const failed: { run: number; reasons: string[] }[] = [];
  let first: Filmed | null = null;
  for (const run of runs) {
    const on = readFilmed(runFiles(dir, run, 'on').take);
    const offDir = runFiles(dir, run, 'off').take;
    const off = existsSync(offDir) ? readFilmed(offDir) : null;
    const reasons = [
      ...(errors.get(run) ?? []),
      ...(typeof on === 'string' ? [on] : on.failures),
      ...(off === null ? [] : typeof off === 'string' ? [off] : off.failures).map(
        (failure) => `camera off: ${failure}`,
      ),
    ];
    if (typeof on === 'string') {
      failed.push({ run, reasons });
      continue;
    }
    first ??= on;
    if (!existsSync(runFiles(dir, run, 'on').record)) {
      failed.push({ run, reasons: [...reasons, 'its take has no record of what the page drew'] });
      continue;
    }
    log(`measuring run ${String(run)}`);
    try {
      profiles.push(await measureRun(dir, run));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      failed.push({ run, reasons: [...reasons, `its frames could not be measured: ${message}`] });
      continue;
    }
    for (const reason of reasons) {
      log(`run ${String(run)}: the take reported: ${reason}`);
    }
  }
  if (first === null || profiles.length === 0) {
    throw new CliError(
      `no run in ${dir} could be measured: ${failed
        .map(
          (each) => `run ${String(each.run)}: ${each.reasons.join('; ') || 'no reason recorded'}`,
        )
        .join('; ')}`,
      EXIT_CHECK_FAILED,
    );
  }
  // The engine filmed: what the receipt names besides Node.
  const engine = Object.entries(first.tools)
    .filter(([name]) => name !== 'node')
    .map(([, version]) => version)
    .join(', ');
  return guiProfile(profiles, {
    backend: first.backend,
    camera: first.camera.name,
    window: { width: first.window.width, height: first.window.height, scale: first.window.scale },
    engine: engine === '' ? null : engine,
    failed,
  });
}

/** A camera's profile, `calibration.json`, read back and checked. */
export function readProfile(file: string): ProfileSummary {
  if (!existsSync(file)) {
    throw new CliError(`${file} does not exist; \`vidtk calibrate\` writes one`);
  }
  const parsed = ProfileSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new CliError(
      `${file}: not a calibration profile of version ${String(CALIBRATION_VERSION)} (${issue?.path.join('.') ?? ''} ${issue?.message ?? ''})`,
    );
  }
  return parsed.data;
}
