/**
 * Every program vidtk runs (asciinema, ffmpeg, ffprobe, Chrome, Git, a scenario's shell)
 * starts through `spawn` or `spawnSync` here, which announce it on a diagnostics channel
 * before it starts and when it ends. The engine stays silent: the command line subscribes
 * for `--verbose` and `--debug` (src/cli/lib/output.ts), and with no subscriber an
 * announcement costs one property read. ESLint refuses `node:child_process`'s spawning
 * functions everywhere else in src/, so no program can start unannounced.
 */

import * as childProcess from 'node:child_process';
import { channel } from 'node:diagnostics_channel';
import { fileURLToPath } from 'node:url';

/** A program about to start: its path or name, its arguments, and its directory if set. */
export interface CommandStart {
  program: string;
  args: readonly string[];
  cwd?: string;
}

/** A program that ended: its exit status, the signal that ended it, or why it never ran. */
export interface CommandEnd {
  program: string;
  status: number | null;
  signal: NodeJS.Signals | null;
  error?: string;
}

/** The channel names, which a subscriber passes to `diagnostics_channel.subscribe`. */
export const COMMAND_START = 'vidtk:command:start';
export const COMMAND_END = 'vidtk:command:end';
const commandStarts = channel(COMMAND_START);
const commandEnds = channel(COMMAND_END);

function announceStart(program: string, rest: unknown[]): void {
  if (!commandStarts.hasSubscribers) {
    return;
  }
  const args = Array.isArray(rest[0]) ? (rest[0] as string[]) : [];
  const options = (Array.isArray(rest[0]) ? rest[1] : rest[0]) as
    { cwd?: string | URL } | undefined;
  const cwd = options?.cwd instanceof URL ? fileURLToPath(options.cwd) : options?.cwd;
  commandStarts.publish({ program, args, ...(cwd === undefined ? {} : { cwd }) });
}

function announceEnd(end: CommandEnd): void {
  if (commandEnds.hasSubscribers) {
    commandEnds.publish(end);
  }
}

/**
 * `child_process.spawn`, announced; the end is announced when the child exits. A child
 * that cannot start emits `error` and no `exit`: its caller handles that, and no listener
 * is added here, which would hide an unhandled one.
 */
export const spawn = ((program: string, ...rest: unknown[]) => {
  announceStart(program, rest);
  const child = (childProcess.spawn as (...a: unknown[]) => childProcess.ChildProcess)(
    program,
    ...rest,
  );
  child.once('exit', (status, signal) => {
    announceEnd({ program, status, signal });
  });
  return child;
}) as typeof childProcess.spawn;

/** `child_process.spawnSync`, announced. */
export const spawnSync = ((program: string, ...rest: unknown[]) => {
  announceStart(program, rest);
  const result = (
    childProcess.spawnSync as (...a: unknown[]) => childProcess.SpawnSyncReturns<unknown>
  )(program, ...rest);
  announceEnd({
    program,
    status: result.status,
    signal: result.signal,
    ...(result.error === undefined ? {} : { error: result.error.message }),
  });
  return result;
}) as typeof childProcess.spawnSync;

/** Quote one argument for a POSIX shell. */
export function shellQuote(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `'${arg.replace(/'/g, `'\\''`)}'`;
}

/** A command as a line to paste into a shell, with the directory it ran in if one was set. */
export function commandLine(start: CommandStart): string {
  const line = [start.program, ...start.args].map(shellQuote).join(' ');
  return start.cwd === undefined ? line : `cd ${shellQuote(start.cwd)} && ${line}`;
}
