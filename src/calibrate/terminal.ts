/**
 * The terminal backend's calibration. A terminal take has no camera: `vidtk take` records
 * a real PTY's output into a cast, with asciinema's time for each write, and the render
 * draws the cast frame by frame from those times. So this calibration times the cast. A
 * script (`stage/calibrate-terminal.mjs`) writes a counter at a known rate and bursts of
 * lines, each line carrying the time it was written on the script's clock; the profile
 * holds the cast's time for each line against it, once the constant offset between the two
 * clocks (their median difference) is taken out.
 *
 * The render is not filmed. It places each cast event in the first frame at or after its
 * time, so it adds at most one frame (`render_frame_ms`) to the cast's own error, and
 * `vidtk verify` checks a master against its cast frame by frame.
 *
 * A calibration directory for the terminal holds `calibrate-terminal.yaml` and, for each
 * run `n`, `run-<n>.cast` with its receipt.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { stringify } from 'yaml';
import { parseCast } from '../backends/terminal/cast.js';
import { receiptPath, take } from '../backends/terminal/take.js';
import { CliError } from '../core/errors.js';
import { writeFileAtomic } from '../core/fsutil.js';
import { STAGE_DIR } from '../core/paths.js';
import { DEFAULTS } from '../core/settings.js';
import {
  CALIBRATION_VERSION,
  type CalibrationProfile,
  measureOf,
  type Stats,
  stats,
} from '../measure/calibration.js';
import { measureText } from './report.js';

/** The script, under the package's `stage/` directory. */
export const TERMINAL_SCRIPT = 'calibrate-terminal.mjs';

/**
 * The most a cast's time for a line may be off, p95, before the calibration fails: one
 * frame at the render's default rate (`video.fps`), since an error under a frame moves
 * output by at most one frame in the video. asciinema 3.2.1 on an M-series Mac was off by
 * 0.4 to 1.2 ms at p95 and at most 5.9 ms, in three runs at load average 12
 * (docs/project/research/research-2026-12-02-capture-calibration.md).
 */
export const TERMINAL_ERROR_FLOOR_MS = 1000 / DEFAULTS.video.fps;

/** What the script's header says it will write. */
export interface ScriptPlan {
  rate_hz: number;
  count: number;
  bursts: number;
  burst_lines: number;
  gap_ms: number;
}

/** A line the script wrote, with the cast's time for it. */
interface Line {
  kind: 'c' | 'b';
  /** The counter's sequence number, or the burst's number. */
  seq: number;
  written_ms: number;
  cast_ms: number;
  /** The cast event the line ended in. */
  event: number;
}

/** One run's profile. */
export interface TerminalRun {
  run: number;
  plan: ScriptPlan;
  lines: { expected: number; found: number; delivered_pct: number };
  /** The cast's time for each counter line less the script's, after their median difference. */
  timestamp_error_ms: Stats;
  /** The script's own lateness against its schedule, which the cast cannot be blamed for. */
  script_late_ms: Stats;
  bursts: { events_max: number; spread_max_ms: number | null };
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

const HEADER = /^vidtk-cal rate=(\d+) count=(\d+) bursts=(\d+)x(\d+) gap=(\d+)$/;
const COUNTER = /^c (\d{4}) (\d+\.\d)$/;
const BURST = /^b (\d+) (\d{2}) (\d+\.\d)$/;
/** CSI and OSC escape sequences, which the shell's prompt and the cast's markers write. */
// eslint-disable-next-line no-control-regex
const ESCAPES = /\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)/g;

/** Profile one run's cast: its text, as `vidtk take` wrote it. */
export function profileTerminalRun(run: number, castText: string): TerminalRun {
  const { events } = parseCast(castText);
  let pending = '';
  let plan: ScriptPlan | null = null;
  const lines: Line[] = [];
  for (const [index, event] of events.entries()) {
    if (event.code !== 'o') {
      continue;
    }
    pending += event.data;
    const ended = pending.split('\n');
    pending = ended.pop() ?? '';
    for (const raw of ended) {
      const text = raw.replace(ESCAPES, '').replaceAll('\r', '').trim();
      const header = HEADER.exec(text);
      if (header !== null) {
        const [rate, count, bursts, burstLines, gap] = header.slice(1).map(Number);
        plan = {
          rate_hz: rate!,
          count: count!,
          bursts: bursts!,
          burst_lines: burstLines!,
          gap_ms: gap!,
        };
        continue;
      }
      const counter = COUNTER.exec(text);
      const burst = counter === null ? BURST.exec(text) : null;
      const cast_ms = event.time * 1000;
      if (counter !== null) {
        lines.push({
          kind: 'c',
          seq: Number(counter[1]),
          written_ms: Number(counter[2]),
          cast_ms,
          event: index,
        });
      } else if (burst !== null) {
        lines.push({
          kind: 'b',
          seq: Number(burst[1]),
          written_ms: Number(burst[3]),
          cast_ms,
          event: index,
        });
      }
    }
  }
  if (plan === null) {
    throw new CliError(
      `run ${String(run)}: the cast holds no calibration header; the script did not run`,
    );
  }
  const p: ScriptPlan = plan;
  const counters = lines.filter((line) => line.kind === 'c');
  // The counter's lines, one a write: a burst's forty share one write's time, and would
  // outvote them in the median.
  const offsets = counters.map((line) => line.cast_ms - line.written_ms);
  const offset = stats(offsets).median ?? 0;
  const interval = 1000 / p.rate_hz;
  const first = counters[0];
  const byBurst = new Map<number, Line[]>();
  for (const line of lines.filter((each) => each.kind === 'b')) {
    byBurst.set(line.seq, [...(byBurst.get(line.seq) ?? []), line]);
  }
  const burstLines = [...byBurst.values()];
  const expected = p.count + p.bursts * p.burst_lines;
  return {
    run,
    plan: p,
    lines: {
      expected,
      found: lines.length,
      delivered_pct: round1((100 * lines.length) / expected),
    },
    timestamp_error_ms: stats(offsets.map((value) => Math.abs(value - offset))),
    script_late_ms: stats(
      first === undefined
        ? []
        : counters.map(
            (line) => line.written_ms - (first.written_ms + (line.seq - first.seq) * interval),
          ),
    ),
    bursts: {
      events_max: Math.max(
        0,
        ...burstLines.map((each) => new Set(each.map((line) => line.event)).size),
      ),
      spread_max_ms:
        burstLines.length === 0
          ? null
          : round1(
              Math.max(
                ...burstLines.map(
                  (each) =>
                    Math.max(...each.map((line) => line.cast_ms)) -
                    Math.min(...each.map((line) => line.cast_ms)),
                ),
              ),
            ),
    },
  };
}

/** The measures of a terminal profile, by name, from each run. */
const TERMINAL_MEASURES: Record<string, (run: TerminalRun) => number | null> = {
  delivered_pct: (run) => run.lines.delivered_pct,
  timestamp_error_median_ms: (run) => run.timestamp_error_ms.median,
  timestamp_error_p95_ms: (run) => run.timestamp_error_ms.p95,
  timestamp_error_max_ms: (run) => run.timestamp_error_ms.max,
  burst_spread_max_ms: (run) => run.bursts.spread_max_ms,
  script_late_p95_ms: (run) => run.script_late_ms.p95,
};

export type TerminalProfile = CalibrationProfile<TerminalRun> & {
  render: { fps: number; frame_ms: number };
};

/** Aggregate a terminal calibration's runs into its profile, with its verdict. */
export function terminalProfile(
  runs: readonly TerminalRun[],
  engine: string | null,
): TerminalProfile {
  const measures = Object.fromEntries(
    Object.entries(TERMINAL_MEASURES).map(([name, of]) => [name, measureOf(runs.map(of))]),
  );
  const rate = runs[0]?.plan.rate_hz ?? DEFAULTS.video.fps;
  const reasons = runs.flatMap((run) => [
    ...(run.lines.found < run.lines.expected
      ? [
          `run ${String(run.run)}: the cast holds ${String(run.lines.found)} of the ${String(run.lines.expected)} lines the script wrote`,
        ]
      : []),
    ...((run.timestamp_error_ms.p95 ?? 0) > TERMINAL_ERROR_FLOOR_MS
      ? [
          `run ${String(run.run)}: the cast's times are off by ${String(run.timestamp_error_ms.p95)} ms at p95, over the floor of ${TERMINAL_ERROR_FLOOR_MS.toFixed(1)} ms (a frame)`,
        ]
      : []),
  ]);
  const p95s = runs.map((run) => run.timestamp_error_ms.p95).filter((v): v is number => v !== null);
  return {
    kind: 'vidtk.calibration',
    calibration_version: CALIBRATION_VERSION,
    backend: 'terminal',
    camera: 'cast',
    window: null,
    engine,
    repeats: runs.length,
    expected_interval_ms: round1(1000 / rate),
    refresh_hz: rate,
    measures,
    resolution: {
      latency_ms: p95s.length === 0 ? null : Math.max(...p95s),
      stall_frames: null,
      hitch_ms_per_s: null,
      dropped_pct: null,
    },
    floors: {
      delivered_pct: 100,
      timestamp_error_p95_ms: round1(TERMINAL_ERROR_FLOOR_MS),
    },
    verdict: { ok: reasons.length === 0, reasons },
    runs: [...runs],
    render: { fps: DEFAULTS.video.fps, frame_ms: round1(1000 / DEFAULTS.video.fps) },
  };
}

/** The profile as lines for a person. */
export function terminalProfileLines(profile: TerminalProfile): string[] {
  const m = profile.measures;
  return [
    `terminal calibration, ${profile.engine ?? 'asciinema'}, ${String(profile.repeats)} runs`,
    `  lines            delivered ${measureText(m.delivered_pct, '%')}`,
    `  timestamp error  median ${measureText(m.timestamp_error_median_ms, ' ms')}, p95 ` +
      `${measureText(m.timestamp_error_p95_ms, ' ms')}, max ${measureText(m.timestamp_error_max_ms, ' ms')}`,
    `  bursts           spread at most ${measureText(m.burst_spread_max_ms, ' ms')}`,
    `  script           late ${measureText(m.script_late_p95_ms, ' ms')} at p95 against its own schedule`,
    `  render           at most one frame more, ${String(profile.render.frame_ms)} ms at ${String(profile.render.fps)} fps`,
  ];
}

/** The terminal calibration's scenario. */
function terminalScenario(): Record<string, unknown> {
  return {
    title: 'vidtk terminal calibration',
    terminal: { cols: 72, rows: 12 },
    // The script runs from the package's stage directory, with the Node running vidtk.
    cwd: STAGE_DIR,
    path: [dirname(process.execPath)],
    typing: { seed: 1 },
    steps: [{ label: 'calibrate', run: `node ${TERMINAL_SCRIPT}`, hold: 0.5 }],
  };
}

const castOf = (dir: string, run: number): string => join(dir, `run-${String(run)}.cast`);

/** The runs a terminal calibration directory holds, in order. */
export function terminalRunsIn(dir: string): number[] {
  return readdirSync(dir)
    .map((name) => /^run-(\d+)\.cast$/.exec(name)?.[1])
    .filter((run): run is string => run !== undefined)
    .map(Number)
    .sort((a, b) => a - b);
}

/** Take the script `repeats` times into `dir` (unless `film` is false) and profile the casts. */
export function calibrateTerminal(options: {
  dir: string;
  repeats: number;
  film: boolean;
  log: (line: string) => void;
}): TerminalProfile {
  const { dir, repeats, log } = options;
  let runs: number[];
  if (options.film) {
    const file = join(dir, 'calibrate-terminal.yaml');
    writeFileAtomic(
      file,
      `# Written by vidtk calibrate for this calibration; the paths are this machine's.\n${stringify(terminalScenario())}`,
    );
    runs = Array.from({ length: repeats }, (_, i) => i + 1);
    for (const run of runs) {
      log(`run ${String(run)} of ${String(repeats)}`);
      take(file, castOf(dir, run), { quiet: true });
    }
  } else {
    runs = existsSync(dir) ? terminalRunsIn(dir) : [];
    if (runs.length === 0) {
      throw new CliError(`${dir} holds no terminal calibration runs (run-<n>.cast)`);
    }
  }
  // The recorder, as the first run's receipt names it.
  const receipt = receiptPath(castOf(dir, runs[0]!));
  const tools = existsSync(receipt)
    ? (JSON.parse(readFileSync(receipt, 'utf8')) as { tools?: Record<string, unknown> }).tools
    : undefined;
  const engine = typeof tools?.asciinema === 'string' ? tools.asciinema : null;
  return terminalProfile(
    runs.map((run) => profileTerminalRun(run, readFileSync(castOf(dir, run), 'utf8'))),
    engine,
  );
}
