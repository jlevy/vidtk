/**
 * Output for the command line. Results go to stdout (JSON with `--json`, else a human
 * summary); progress and diagnostics go to stderr, so stdout stays clean for pipes.
 */

import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import pc from 'picocolors';
import {
  COMMAND_END,
  COMMAND_START,
  type CommandEnd,
  type CommandStart,
  commandLine,
} from '../../core/commands.js';

export type ColorOption = 'auto' | 'always' | 'never';

export interface GlobalOptions {
  json: boolean;
  quiet: boolean;
  verbose: boolean;
  /** Implies `verbose`. */
  debug: boolean;
  color: ColorOption;
}

export const ICONS = { SUCCESS: '✓', ERROR: '✗', WARN: '⚠' } as const;

/** Precedence: --color, then NO_COLOR, then FORCE_COLOR, then whether the stream is a TTY. */
export function shouldColorize(
  option: ColorOption,
  stream: NodeJS.WriteStream = process.stderr,
): boolean {
  if (option === 'always') {
    return true;
  }
  if (option === 'never') {
    return false;
  }
  if (process.env.NO_COLOR) {
    return false;
  }
  if (process.env.FORCE_COLOR && process.env.FORCE_COLOR !== '0') {
    return true;
  }
  return stream.isTTY;
}

export function createOutput(options: GlobalOptions) {
  // Each stream is coloured by whether it is a terminal: `vidtk doctor | cat` gets plain
  // results while its warnings still reach the terminal in colour.
  const c = pc.createColors(shouldColorize(options.color, process.stdout));
  const d = pc.createColors(shouldColorize(options.color, process.stderr));
  /** Colours for results, which go to stdout. */
  const colors = {
    success: c.green,
    error: c.red,
    warn: c.yellow,
    dim: c.dim,
    bold: c.bold,
    path: c.cyan,
  };
  return {
    colors,
    /** Progress and notes: stderr, suppressed by --quiet and --json. */
    note(message: string): void {
      if (!options.quiet && !options.json) {
        process.stderr.write(`${d.dim(message)}\n`);
      }
    },
    /** The command's result: JSON on stdout with --json, else the human summary. */
    result(value: unknown, human: string): void {
      if (options.json) {
        process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
      } else {
        process.stdout.write(`${human}\n`);
      }
    },
    /** A result that is a list, one item per line, for a pipe: nothing at all when empty. */
    resultLines(value: unknown, lines: string[]): void {
      if (options.json) {
        process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
      } else if (lines.length > 0) {
        process.stdout.write(`${lines.join('\n')}\n`);
      }
    },
    /** A warning on stderr, even with --quiet; with --json the result carries it instead. */
    warn(message: string): void {
      if (!options.json) {
        process.stderr.write(`${d.yellow('warning:')} ${message}\n`);
      }
    },
    /** Always shown, on stderr; `{"error": ...}` with --json. */
    error(message: string): void {
      if (options.json) {
        process.stderr.write(`${JSON.stringify({ error: message })}\n`);
      } else {
        process.stderr.write(`${d.red(`${ICONS.ERROR} error:`)} ${message}\n`);
      }
    },
  };
}

export type Output = ReturnType<typeof createOutput>;

/** How a program ended, as `--debug` prints it. */
export function describeEnd(end: CommandEnd): string {
  if (end.error !== undefined) {
    return `did not start: ${end.error}`;
  }
  return end.signal === null ? `exit ${String(end.status)}` : `killed by ${end.signal}`;
}

/**
 * Print each program vidtk runs, on stderr: at `--verbose` its command line, after `+ ` as
 * `set -x` traces one and ready to paste into a shell, and at `--debug` how it ended too,
 * so a failure vidtk handled is visible.
 * Returns the function that stops printing.
 */
export function reportCommands(options: GlobalOptions): () => void {
  if (!options.verbose && !options.debug) {
    return () => undefined;
  }
  const d = pc.createColors(shouldColorize(options.color, process.stderr));
  const onStart = (message: unknown): void => {
    process.stderr.write(`${d.dim(`+ ${commandLine(message as CommandStart)}`)}\n`);
  };
  const onEnd = (message: unknown): void => {
    process.stderr.write(`${d.dim(`  → ${describeEnd(message as CommandEnd)}`)}\n`);
  };
  subscribe(COMMAND_START, onStart);
  if (options.debug) {
    subscribe(COMMAND_END, onEnd);
  }
  return () => {
    unsubscribe(COMMAND_START, onStart);
    unsubscribe(COMMAND_END, onEnd);
  };
}
