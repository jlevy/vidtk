/**
 * What a GUI take prepares before it opens the page and takes down after: the scenario's
 * setup commands, and its server, a static file server or the application itself, started
 * and stopped with bounded waits.
 *
 * gui-demo built its corpus and started Metabrowser's own server (`corpus.mjs`,
 * `setup.mjs`); a vidtk scenario names its own commands and server instead, and they run
 * like a terminal scenario's commands: in the scenario's `cwd`, with only the allowlisted
 * environment (src/core/env.ts) and what the scenario adds.
 */

import type { ChildProcess } from 'node:child_process';
import { spawn, spawnSync } from '../core/commands.js';
import { allowlistedEnv } from '../core/env.js';
import { CliError } from '../core/errors.js';
import type { GuiScenario } from '../scenario/gui.js';
import { onStop } from './lifecycle.js';

/**
 * How long a server is given to exit after SIGTERM, then again after SIGKILL. gui-demo's
 * Metabrowser server exited within it (corpus.mjs, SERVER_EXIT_MS).
 */
const SERVER_EXIT_MS = 5_000;
/** How often the ready address is asked, and how long one ask may take. */
const READY_POLL_MS = 100;
const READY_ASK_MS = 2_000;
/** The end of a server's output kept to explain a failed start. */
const OUTPUT_TAIL_CHARS = 2_000;

/** The environment a GUI scenario's commands and server run with. */
export function guiCommandEnv(
  scenario: Pick<GuiScenario, 'pass_env' | 'env' | 'resolvedPath'>,
  parent: NodeJS.ProcessEnv = process.env,
): Record<string, string> {
  return {
    ...allowlistedEnv(parent, scenario.pass_env),
    ...scenario.env,
    PATH: [...scenario.resolvedPath, parent.PATH ?? ''].join(':'),
  };
}

/** Run the scenario's setup commands in order, out of the film; the first failure throws. */
export function runSetup(scenario: GuiScenario, log: (line: string) => void): void {
  for (const command of scenario.setup) {
    log(`setup: ${command}`);
    const result = spawnSync(scenario.shell, ['-c', command], {
      cwd: scenario.resolvedCwd,
      env: guiCommandEnv(scenario),
      stdio: ['ignore', 'pipe', 'pipe'],
      encoding: 'utf8',
    });
    if (result.status !== 0) {
      const output = `${result.stdout}${result.stderr}`.trim().slice(-OUTPUT_TAIL_CHARS);
      throw new CliError(
        `setup command failed (exit ${String(result.status ?? result.signal)}): ${command}` +
          (output === '' ? '' : `\n${output}`),
        1,
      );
    }
  }
}

/** A running server: its address, and a stop that is safe to call twice. */
export interface RunningServer {
  ready: string;
  stop(): Promise<void>;
}

const exited = (child: ChildProcess): boolean =>
  child.exitCode !== null || child.signalCode !== null;

/** Signal the server's whole process group: a shell's children go with it. */
function signalGroup(child: ChildProcess, signal: NodeJS.Signals): void {
  if (child.pid === undefined) {
    return;
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // The group is gone already.
  }
}

async function exitWithin(child: ChildProcess, ms: number): Promise<void> {
  if (exited(child)) {
    return;
  }
  let bound: NodeJS.Timeout | undefined;
  await Promise.race([
    new Promise((resolve) => child.once('exit', resolve)),
    new Promise((resolve) => (bound = setTimeout(resolve, ms))),
  ]);
  clearTimeout(bound);
}

/**
 * Start the scenario's server in its own process group and wait, at most its `timeout`,
 * for its `ready` address to answer with a success. Its stop is registered with the
 * lifecycle, so an interrupted take stops it too.
 */
export async function startServer(
  scenario: GuiScenario,
  log: (line: string) => void,
): Promise<RunningServer | null> {
  const server = scenario.server;
  if (server === undefined) {
    return null;
  }
  log(`server: ${server.run}`);
  const child = spawn(scenario.shell, ['-c', server.run], {
    cwd: scenario.resolvedCwd,
    env: guiCommandEnv(scenario),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  const keep = (chunk: Buffer): void => {
    output = `${output}${chunk.toString()}`.slice(-OUTPUT_TAIL_CHARS);
  };
  child.stdout.on('data', keep);
  child.stderr.on('data', keep);
  let spawnError: Error | undefined;
  child.once('error', (error) => {
    spawnError = error;
  });
  const stop = onStop(async () => {
    signalGroup(child, 'SIGTERM');
    await exitWithin(child, SERVER_EXIT_MS);
    if (!exited(child)) {
      signalGroup(child, 'SIGKILL');
      await exitWithin(child, SERVER_EXIT_MS);
    }
    child.stdout.destroy();
    child.stderr.destroy();
  });
  const fail = async (why: string): Promise<never> => {
    await stop();
    const tail = output.trim();
    throw new CliError(
      `server \`${server.run}\` ${why}${tail === '' ? '' : `\nits output, the end:\n${tail}`}`,
      1,
    );
  };

  const deadline = Date.now() + server.timeout * 1000;
  let last = 'no answer';
  for (;;) {
    if (spawnError !== undefined) {
      return fail(`could not start: ${spawnError.message}`);
    }
    if (exited(child)) {
      return fail(
        `exited (${String(child.exitCode ?? child.signalCode)}) before ${server.ready} answered`,
      );
    }
    try {
      const response = await fetch(server.ready, { signal: AbortSignal.timeout(READY_ASK_MS) });
      await response.body?.cancel();
      if (response.ok) {
        return { ready: server.ready, stop };
      }
      last = `status ${response.status}`;
    } catch {
      // Not answering yet; the deadline bounds the wait.
    }
    if (Date.now() > deadline) {
      return fail(`was not ready in ${server.timeout} s: ${server.ready} gave ${last}`);
    }
    await new Promise((resolve) => setTimeout(resolve, READY_POLL_MS));
  }
}
