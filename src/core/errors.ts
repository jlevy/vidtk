import { inspect } from 'node:util';

/**
 * Exit codes. 1: a check ran and failed, or something unexpected went wrong; either way
 * the user's input was fine. 2: input or environment the user must fix (a usage error, a
 * missing file, a missing program). `tbd guidelines typescript-cli-tool-rules` sets 1 for
 * unexpected errors.
 */
export const EXIT_CHECK_FAILED = 1;
export const EXIT_UNEXPECTED = 1;
export const EXIT_USAGE = 2;
/** The conventional code for a run the user interrupted with Ctrl-C (128 + SIGINT). */
export const EXIT_INTERRUPTED = 130;

/** An error the command line reports as one line, with the exit code it chose. */
export class CliError extends Error {
  readonly exitCode: number;

  /** `options.cause` keeps the error this one explains, which `--verbose` prints. */
  constructor(message: string, exitCode: number = EXIT_USAGE, options?: ErrorOptions) {
    super(message, options);
    this.name = 'CliError';
    this.exitCode = exitCode;
  }
}

/** Node's codes for a path the user named that cannot be read: input to fix, not a crash. */
const INPUT_CODES = new Set(['ENOENT', 'ENOTDIR', 'EISDIR', 'EACCES', 'EPERM']);

/** The exit code for an error that reached the top of the command line. */
export function exitCodeFor(error: unknown): number {
  if (error instanceof CliError) {
    return error.exitCode;
  }
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code !== undefined && INPUT_CODES.has(code) ? EXIT_USAGE : EXIT_UNEXPECTED;
}

/** The error's message, then each cause's, as `--verbose` prints them: stack first. */
export function describeError(error: unknown, verbose: boolean): string {
  const lines: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current !== undefined && depth < 10; depth++) {
    const err = current instanceof Error ? current : new Error(inspect(current));
    const text = verbose ? (err.stack ?? err.message) : err.message;
    lines.push(depth === 0 ? text : `caused by: ${text}`);
    if (!verbose) {
      break;
    }
    current = err.cause;
  }
  return lines.join('\n');
}
