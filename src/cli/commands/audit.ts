/**
 * `vidtk audit`: what a person would have seen wait in a GUI take, step by step: the busy
 * states the page showed and the requests it made again (src/verify/audit.ts).
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { CliError } from '../../core/errors.js';
import { parseOverride } from '../../core/settings.js';
import { readTrack } from '../../core/track.js';
import { isTakeDir, takeSettings } from '../../gui/receipt.js';
import { type AuditReport, auditTrack } from '../../verify/audit.js';
import { context } from '../lib/context.js';
import type { Output } from '../lib/output.js';

interface AuditOptions {
  set: string[];
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** Requests are long; a line shows this many characters of one. */
const REQUEST_CHARS = 150;
/** The most repeated requests listed after the steps. */
const REPEATED_LISTED = 25;

function auditLines(out: Output, report: AuditReport): string[] {
  const { totals } = report;
  const lines = [
    `${report.title ?? 'a take'} on ${report.backend ?? '?'}, ${String(report.duration_seconds ?? '?')} s`,
    `${String(totals.busy_steps)} steps showed a busy state; ${String(totals.reads)} reads, ` +
      `${String(totals.again)} of them again`,
    ...report.failures.map((failure) => `${out.colors.error('FAILED')} ${failure}`),
  ];
  for (const step of report.steps) {
    const busy = Object.entries(step.busy_ms).map(
      ([selector, ms]) => `${selector} ${String(ms)} ms`,
    );
    const ready = step.ready_ms === null ? '' : `  ready ${String(step.ready_ms)} ms`;
    lines.push(
      `${String(step.step + 1).padStart(2)} ${step.label}${ready}  reads ${String(step.reads)}`,
    );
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
    .description('list what a GUI take waited on: busy states and repeated requests, by step')
    .argument('<take>', 'the GUI take directory (`take`, or `make`’s *.take)')
    .option(
      '--set <path=value>',
      'set a setting, such as audit.ignore, over the take’s; repeatable',
      collect,
      [],
    )
    .action((takeDir: string, opts: AuditOptions, command: Command) => {
      const { out } = context(command);
      if (!isTakeDir(takeDir)) {
        throw new CliError(`${takeDir} is not a GUI take directory`);
      }
      const { settings } = takeSettings(takeDir, opts.set.map(parseOverride));
      const ignore = settings.audit.ignore.map((source) => new RegExp(source));
      const report = auditTrack(readTrack(join(takeDir, 'track.jsonl')), ignore);
      out.result(report, auditLines(out, report).join('\n'));
    });
}
