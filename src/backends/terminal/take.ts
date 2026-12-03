/**
 * `take`: run a scenario for real inside `asciinema rec --headless` and keep the result
 * as an asciicast with chapter markers, plus a receipt of what ran and how long it took.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { extractMarkers, formatCast, markerTimes, parseCast } from './cast.js';
import { runHidden, type StepTiming } from './driver.js';
import { allowlistedEnv } from '../../core/env.js';
import { CliError } from '../../core/errors.js';
import { temporarySibling, writeFileAtomic, writeJsonAtomic } from '../../core/fsutil.js';
import { CLI_MAIN } from '../../core/paths.js';
import {
  type Provenance,
  provenance,
  receiptRelative,
  sourceName,
  type SourceState,
  sourceState,
} from '../../core/provenance.js';
import { loadScenario } from '../../scenario/terminal.js';
import type { Override, ResolvedSetting, Source } from '../../core/settings.js';
import { findProgram, programVersion } from '../../core/tools.js';

export interface TakeReceipt {
  kind: 'vidtk.take';
  cast: string;
  scenario: string;
  title: string;
  terminal: string;
  duration_seconds: number;
  typing: { model: 'vidtk digraph model'; wpm: number; seed: number; jitter: number };
  /** The settings that shaped the take, each with where its value came from. */
  settings: Record<string, { value: unknown; source: Source }>;
  command_output: 'real execution in the recording PTY, real timing';
  /** Names, never values, of the variables the commands saw besides those the scenario sets. */
  env_passed: string[];
  steps: (StepTiming & { cast_seconds: number | null })[];
  tools: Record<string, string>;
  provenance: Provenance;
}

/** Quote one argument for a POSIX shell. */
export function shellQuote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** What `asciinema --version` prints for 3.x: "asciinema 3.2.1"; 2.x prints "asciinema 2.3.0". */
export const ASCIINEMA_3 = /^asciinema 3\.\d+/;

export function receiptPath(castPath: string): string {
  return castPath.replace(/\.cast$/, '') + '.receipt.json';
}

/** The settings a take uses; the rest shape the render. */
export const TAKE_SETTINGS = /^(terminal\.(cols|rows)|typing\.\w+|lead_in|hold|tail)$/;

/** Settings as a receipt records them: by key, with value and source. */
export function settingsRecord(
  sources: readonly ResolvedSetting[],
  keep: (key: string) => boolean = () => true,
): Record<string, { value: unknown; source: Source }> {
  return Object.fromEntries(
    sources.filter((s) => keep(s.key)).map((s) => [s.key, { value: s.value, source: s.source }]),
  );
}

/**
 * Take `scenarioFile` into `castPath`. `source` is the scenario repository's state from
 * before anything ran, when the caller sampled it (as `make` does, for its render
 * receipts too); otherwise it is sampled here, before setup, since setup, the steps, and
 * the cast itself may write into the tree.
 */
export function take(
  scenarioFile: string,
  castPath: string,
  options: {
    quiet?: boolean;
    overrides?: readonly Override[];
    source?: SourceState | null;
  } = {},
): TakeReceipt {
  const overrides = options.overrides ?? [];
  const scenario = loadScenario(scenarioFile, process.env, overrides);
  const source =
    options.source === undefined ? sourceState(dirname(scenario.file)) : options.source;
  const asciinema = findProgram('asciinema');
  const version = programVersion(asciinema, ['--version']);
  if (!ASCIINEMA_3.test(version)) {
    throw new CliError(`asciinema 3.x is required; found "${version}"`);
  }

  // Setup runs before asciinema starts: it is preparation, not part of the take, and a
  // slow one (warming a page cache) would otherwise open the video on a blank screen.
  try {
    runHidden(scenario, scenario.setup);
  } catch (error) {
    throw new CliError(`setup: ${(error as Error).message}`, 1);
  }

  // The driver inside asciinema's PTY sees this environment and gives its commands the
  // allowlisted part of it (src/core/env.ts).
  const asciinemaEnv = { ...process.env, TERM: 'xterm-256color' };
  const raw = temporarySibling(castPath);
  const sidecar = temporarySibling(receiptPath(castPath));
  const inner = [
    process.execPath,
    CLI_MAIN,
    '__drive',
    scenario.file,
    '--sidecar',
    sidecar,
    '--overrides',
    JSON.stringify(overrides),
  ]
    .map(shellQuote)
    .join(' ');
  try {
    const result = spawnSync(
      asciinema,
      [
        'rec',
        '--headless',
        '--overwrite',
        '--window-size',
        `${scenario.terminal.cols}x${scenario.terminal.rows}`,
        '--command',
        inner,
        raw,
      ],
      { stdio: ['ignore', options.quiet ? 'ignore' : 2, 2], env: asciinemaEnv },
    );
    if (result.status !== 0) {
      throw new CliError(`asciinema exited with status ${String(result.status)}`, 1);
    }

    const recorded = parseCast(readFileSync(raw, 'utf8'));
    const events = extractMarkers(recorded.events);
    const header = {
      version: 3 as const,
      term: { cols: scenario.terminal.cols, rows: scenario.terminal.rows, type: 'xterm-256color' },
      ...(recorded.header.timestamp === undefined ? {} : { timestamp: recorded.header.timestamp }),
      title: scenario.title,
      env: { TERM: 'xterm-256color' },
    };
    writeFileAtomic(castPath, formatCast({ header, events }));

    const timings = JSON.parse(readFileSync(sidecar, 'utf8')) as StepTiming[];
    const marks = markerTimes(events);
    const receiptFile = receiptPath(castPath);
    const receipt: TakeReceipt = {
      kind: 'vidtk.take',
      cast: receiptRelative(receiptFile, castPath),
      scenario: sourceName(scenario.file, source),
      title: scenario.title,
      terminal: `${scenario.terminal.cols}x${scenario.terminal.rows}`,
      duration_seconds: events.at(-1)?.time ?? 0,
      typing: {
        model: 'vidtk digraph model',
        wpm: scenario.typing.wpm,
        seed: scenario.typing.seed,
        jitter: scenario.typing.jitter,
      },
      settings: settingsRecord(scenario.sources, (key) => TAKE_SETTINGS.test(key)),
      command_output: 'real execution in the recording PTY, real timing',
      env_passed: Object.keys(allowlistedEnv(asciinemaEnv, scenario.pass_env))
        .filter((name) => !(name in scenario.env))
        .sort(),
      steps: timings.map((step) => ({ ...step, cast_seconds: marks.get(step.label) ?? null })),
      tools: { asciinema: version, node: process.version },
      provenance: provenance(receiptFile, source, {
        sources: [scenario.file],
        outputs: [castPath],
      }),
    };
    writeJsonAtomic(receiptFile, receipt);
    return receipt;
  } finally {
    rmSync(raw, { force: true });
    rmSync(sidecar, { force: true });
  }
}
