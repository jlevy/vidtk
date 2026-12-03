/**
 * `vidtk audit`: what a person would have seen wait in a GUI take, step by step: the busy
 * states the page showed and the requests it made again (src/verify/audit.ts), and what
 * the take's frames show of each step's latency and smoothness (src/measure/). The frame
 * metrics are written beside the take as `metrics.json`; they are advisory, and no check
 * fails on them. Measuring decodes the frames with ffmpeg; without it, the audit lists the
 * rest and says the frames were not measured.
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { CliError } from '../../core/errors.js';
import { parseOverride } from '../../core/settings.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import { whichProgram } from '../../core/tools.js';
import { ofKind, readTrack } from '../../core/track.js';
import { isTakeDir, takeSettings } from '../../gui/receipt.js';
import { readProfile } from '../../calibrate/measure.js';
import { DEFAULT_PARAMETERS } from '../../measure/analyse.js';
import type { ProfileSummary } from '../../measure/calibration.js';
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

function auditLines(
  out: Output,
  report: AuditReport,
  metrics: Metrics | keyof typeof UNMEASURED,
  profile: ProfileSummary | null = null,
): string[] {
  const { totals } = report;
  const lines = [
    `${report.title ?? 'a take'} on ${report.backend ?? '?'}, ${String(report.duration_seconds ?? '?')} s`,
    `${String(totals.busy_steps)} steps showed a busy state; ${String(totals.reads)} reads, ` +
      `${String(totals.again)} of them again`,
    typeof metrics === 'string' ? UNMEASURED[metrics] : metricsSummary(metrics),
    ...report.failures.map((failure) => `${out.colors.error('FAILED')} ${failure}`),
  ];
  const measured = new Map(
    typeof metrics === 'string' ? [] : metrics.steps.map((step) => [step.step, step]),
  );
  for (const step of report.steps) {
    const busy = Object.entries(step.busy_ms).map(
      ([selector, ms]) => `${selector} ${String(ms)} ms`,
    );
    const ready = step.ready_ms === null ? '' : `  ready ${String(step.ready_ms)} ms`;
    lines.push(
      `${String(step.step + 1).padStart(2)} ${step.label}${ready}  reads ${String(step.reads)}`,
    );
    const frames = measured.get(step.step);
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
      if (profile !== null && profile.backend !== report.backend) {
        out.warn(
          `${opts.calibration ?? ''} profiles the ${profile.backend} backend, not this take's ${report.backend ?? '?'}`,
        );
      }
      const metrics: Metrics | keyof typeof UNMEASURED =
        ofKind(records, 'frame').length === 0
          ? 'none'
          : whichProgram('ffmpeg') === undefined
            ? 'ffmpeg'
            : (measureTake(
                takeDir,
                records,
                profile === null
                  ? DEFAULT_PARAMETERS
                  : { ...DEFAULT_PARAMETERS, expected_interval_ms: profile.expected_interval_ms },
              ) ?? 'none');
      if (typeof metrics !== 'string') {
        const file = join(takeDir, METRICS_FILE);
        writeJsonAtomic(file, metrics);
        out.note(`wrote ${file}`);
      }
      out.result(
        {
          ...report,
          metrics: typeof metrics === 'string' ? null : metrics,
          ...(profile === null
            ? {}
            : {
                calibration: {
                  file: opts.calibration,
                  expected_interval_ms: profile.expected_interval_ms,
                  resolution: profile.resolution,
                },
              }),
        },
        auditLines(out, report, metrics, profile).join('\n'),
      );
    });
}
