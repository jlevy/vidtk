/**
 * `vidtk audit`: what a person would have seen wait in a GUI take, step by step: the busy
 * states the page showed and the requests it made again (src/verify/audit.ts), and what
 * the take's frames show of each step's latency and smoothness (src/measure/). The frame
 * metrics are written into the take directory as `metrics.json`, which a retake replaces
 * with the rest of the take; they are advisory, and no check fails on them. Measuring
 * decodes the frames with ffmpeg; without it, or when the frames cannot be measured, the
 * audit lists the rest, says why the frames were not measured, and exits 0. With a
 * camera's profile from `vidtk calibrate`, pacing is judged at the refresh the camera saw,
 * a metric within the camera's resolution reads as below resolution, and the header
 * gives the profile's quality score with its weak dimensions. A profile of another
 * backend or camera than the take's is refused: its resolution says nothing about it.
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { CliError } from '../../core/errors.js';
import { parseOverride } from '../../core/settings.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import { whichProgram } from '../../core/tools.js';
import { ofKind, readTrack, type TrackRecord } from '../../core/track.js';
import { isTakeDir, takeSettings } from '../../gui/receipt.js';
import { readProfile } from '../../calibrate/measure.js';
import { DEFAULT_PARAMETERS, type MeasureParameters } from '../../measure/analyse.js';
import { type ProfileSummary, weakDimensions } from '../../measure/quality.js';
import { metricsSummary, stepMetricLines } from '../../measure/report.js';
import { METRICS_FILE, type Metrics, measureTake } from '../../measure/take.js';
import { type AuditReport, auditTrack } from '../../verify/audit.js';
import { context } from '../lib/context.js';
import type { Output } from '../lib/output.js';

interface AuditOptions {
  set: string[];
  calibration?: string;
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** Requests are long; a line shows this many characters of one. */
const REQUEST_CHARS = 150;
/** The most repeated requests listed after the steps. */
const REPEATED_LISTED = 25;

/** The frames' line when nothing was measured, by the reason. */
const UNMEASURED = {
  none: 'frames: none in the track, so none measured',
  ffmpeg: 'frames: not measured, since ffmpeg is not on PATH',
} as const;

/** What measuring a take's frames came to: metrics, or the line that says why there are none. */
type Measured = { metrics: Metrics; unmeasured: null } | { metrics: null; unmeasured: string };

/**
 * Measure a take's frames, or say why not. The metrics are advisory, so a take that cannot
 * be measured (a frame file gone, ffmpeg failing or overrunning its bound) is reported in
 * the frames' line, and the rest of the audit stands.
 */
function measure(
  takeDir: string,
  records: readonly TrackRecord[],
  parameters: MeasureParameters,
): Measured {
  if (ofKind(records, 'frame').length === 0) {
    return { metrics: null, unmeasured: UNMEASURED.none };
  }
  if (whichProgram('ffmpeg') === undefined) {
    return { metrics: null, unmeasured: UNMEASURED.ffmpeg };
  }
  try {
    const metrics = measureTake(takeDir, records, parameters);
    return metrics === null
      ? { metrics: null, unmeasured: UNMEASURED.none }
      : { metrics, unmeasured: null };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    return { metrics: null, unmeasured: `frames: not measured: ${reason}` };
  }
}

function auditLines(
  out: Output,
  report: AuditReport,
  measured: Measured,
  profile: ProfileSummary | null,
): string[] {
  const { totals } = report;
  const { metrics } = measured;
  const weak =
    profile === null
      ? []
      : weakDimensions(profile.quality).map(
          (each) => `${each.name} ${String(Math.round(each.score))} ${each.grade}`,
        );
  const lines = [
    `${report.title ?? 'a take'} on ${report.backend ?? '?'}, ${String(report.duration_seconds ?? '?')} s`,
    ...(profile === null
      ? []
      : [
          `calibration: ${profile.camera} ${String(Math.round(profile.quality.score ?? 0))} of 100 (${profile.quality.grade ?? 'not scored'})` +
            (weak.length === 0 ? '' : `; weak: ${weak.join(', ')}`),
        ]),
    `${String(totals.busy_steps)} steps showed a busy state; ${String(totals.reads)} reads, ` +
      `${String(totals.again)} of them again`,
    metrics === null ? measured.unmeasured : metricsSummary(metrics),
    ...report.failures.map((failure) => `${out.colors.error('FAILED')} ${failure}`),
  ];
  const steps = new Map(metrics === null ? [] : metrics.steps.map((step) => [step.step, step]));
  for (const step of report.steps) {
    const busy = Object.entries(step.busy_ms).map(
      ([selector, ms]) => `${selector} ${String(ms)} ms`,
    );
    const ready = step.ready_ms === null ? '' : `  ready ${String(step.ready_ms)} ms`;
    lines.push(
      `${String(step.step + 1).padStart(2)} ${step.label}${ready}  reads ${String(step.reads)}`,
    );
    const frames = steps.get(step.step);
    if (frames !== undefined) {
      lines.push(
        ...stepMetricLines(frames, undefined, profile?.resolution, profile?.expected_interval_ms),
      );
    }
    if (busy.length > 0) {
      lines.push(
        `     busy: ${busy.join(', ')}`,
        ...step.busy_where.map((where) => `       ${where}`),
      );
    }
    const again = new Map<string, number>();
    for (const repeat of step.again) {
      again.set(repeat.request, (again.get(repeat.request) ?? 0) + 1);
    }
    for (const [request, count] of again) {
      lines.push(`     again ${String(count)}x ${request.slice(0, REQUEST_CHARS)}`);
    }
  }
  if (report.repeated.length > 0) {
    lines.push(
      'repeated over the take:',
      ...report.repeated
        .slice(0, REPEATED_LISTED)
        .map(
          ({ request, count }) =>
            `  ${String(count).padStart(3)}x ${request.slice(0, REQUEST_CHARS)}`,
        ),
    );
  }
  return lines;
}

export function registerAudit(program: Command): void {
  program
    .command('audit')
    .description(
      'list what a GUI take waited on, by step: busy states, repeated requests, and what its frames show',
    )
    .argument('<take>', 'the GUI take directory (`take`, or `make`’s *.take)')
    .option(
      '--set <path=value>',
      'set a setting, such as audit.ignore, over the take’s; repeatable',
      collect,
      [],
    )
    .option(
      '--calibration <file>',
      'a camera profile from `vidtk calibrate`: judge pacing at its refresh, and read metrics within its noise as below resolution',
    )
    .action((takeDir: string, opts: AuditOptions, command: Command) => {
      const { out } = context(command);
      if (!isTakeDir(takeDir)) {
        throw new CliError(`${takeDir} is not a GUI take directory`);
      }
      const { settings } = takeSettings(takeDir, opts.set.map(parseOverride));
      const profile = opts.calibration === undefined ? null : readProfile(opts.calibration);
      const ignore = settings.audit.ignore.map((source) => new RegExp(source));
      const records = readTrack(join(takeDir, 'track.jsonl'));
      const report = auditTrack(records, ignore);
      if (profile !== null) {
        const take = records.find((record) => record.kind === 'take') as
          { camera?: { name?: unknown } | null } | undefined;
        const camera = typeof take?.camera?.name === 'string' ? take.camera.name : null;
        if (profile.backend !== report.backend || profile.camera !== camera) {
          throw new CliError(
            `${opts.calibration ?? ''} profiles the ${profile.backend} backend's ${profile.camera} camera, not this take's ${report.backend ?? '?'} ${camera ?? '?'}; calibrate the camera the take used`,
          );
        }
      }
      const measured = measure(
        takeDir,
        records,
        profile === null
          ? DEFAULT_PARAMETERS
          : { ...DEFAULT_PARAMETERS, expected_interval_ms: profile.expected_interval_ms },
      );
      const warnings: string[] = [];
      if (measured.metrics !== null) {
        const file = join(takeDir, METRICS_FILE);
        try {
          writeJsonAtomic(file, measured.metrics);
          out.note(`wrote ${file}`);
        } catch (error) {
          // A take on read-only storage is still audited; only its metrics stay unsaved.
          const warning = `could not write ${file}: ${error instanceof Error ? error.message : String(error)}`;
          warnings.push(warning);
          out.warn(warning);
        }
      }
      out.result(
        {
          ...report,
          ...measured,
          warnings,
          ...(profile === null
            ? {}
            : {
                calibration: {
                  file: opts.calibration,
                  camera: profile.camera,
                  score: profile.quality.score,
                  grade: profile.quality.grade,
                  weak: weakDimensions(profile.quality),
                  summary: profile.summary,
                  expected_interval_ms: profile.expected_interval_ms,
                  resolution: profile.resolution,
                },
              }),
        },
        auditLines(out, report, measured, profile).join('\n'),
      );
    });
}
