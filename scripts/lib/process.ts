/**
 * Programs the gate scripts run: by argument array, never through a shell, and every
 * status checked. A program that cannot start, exits nonzero, or dies on a signal throws,
 * naming the command, so a gate never goes on past a step that did not run.
 */

import { spawnSync, type SpawnSyncOptions } from 'node:child_process';

function describe(program: string, args: readonly string[]): string {
  return [program, ...args].join(' ');
}

function check(
  program: string,
  args: readonly string[],
  result: ReturnType<typeof spawnSync>,
): void {
  if (result.error !== undefined) {
    throw new Error(`${describe(program, args)} did not start: ${result.error.message}`, {
      cause: result.error,
    });
  }
  if (result.status !== 0) {
    const how = result.signal === null ? `exited ${result.status}` : `died on ${result.signal}`;
    throw new Error(`${describe(program, args)} ${how}`);
  }
}

/** Run a program with its output on this process's; throw unless it exits 0. */
export function run(
  program: string,
  args: readonly string[],
  options: SpawnSyncOptions = {},
): void {
  check(program, args, spawnSync(program, args, { stdio: 'inherit', ...options }));
}

/** Run a program and return what it printed on stdout; throw unless it exits 0. */
export function output(
  program: string,
  args: readonly string[],
  options: SpawnSyncOptions = {},
): string {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'inherit'],
    maxBuffer: 64 * 1024 * 1024,
    ...options,
  });
  check(program, args, result);
  return String(result.stdout);
}

/** Report a gate's failure on stderr and set the exit code: 1 for a failed check. */
export function fail(gate: string, error: unknown): void {
  process.stderr.write(`${gate}: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
