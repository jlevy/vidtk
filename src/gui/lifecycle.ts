/**
 * What a GUI command starts must stop when the command does, however it ends: a Chrome, a
 * native host, or an application server left running holds a port and a profile, and the
 * next take would film beside it. Each thing's stop is registered as it starts, and runs
 * when the work ends, when it throws, or when the process is interrupted.
 *
 * Ported from gui-demo's `lifecycle.mjs`. The overall bound gui-demo put on each script is
 * the per-call bounds here instead: every protocol call, wait, server readiness, and
 * camera step has its own.
 */

import { EXIT_INTERRUPTED } from '../core/errors.js';

type Stop = () => Promise<void> | void;
const stops: Stop[] = [];

/**
 * Register a stop, run newest first by `stopAll`. Returns the same stop, run at most once
 * and unregistered once run, for the caller to run when it is done with the thing.
 */
export function onStop(stop: Stop): () => Promise<void> {
  let running: Promise<void> | undefined;
  const once = (): Promise<void> => {
    running ??= Promise.resolve()
      .then(stop)
      .finally(() => {
        stops.splice(stops.indexOf(once), 1);
      });
    return running;
  };
  stops.push(once);
  return once;
}

/** Run every registered stop, newest first; one that throws does not keep the rest. */
export async function stopAll(report: (message: string) => void = () => undefined): Promise<void> {
  for (const stop of [...stops].reverse()) {
    try {
      await stop();
    } catch (error) {
      report(`stop failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

/**
 * On SIGINT, SIGTERM, or SIGHUP, run the registered stops and exit 130, the status of an
 * interrupted command. The CLI installs this once and can query whether shutdown began.
 */
export function stopOnSignals(report: (message: string) => void): () => boolean {
  let stopping = false;
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (stopping) {
        return;
      }
      stopping = true;
      report(`stopping on ${signal}`);
      void stopAll(report).finally(() => process.exit(EXIT_INTERRUPTED));
    });
  }
  return () => stopping;
}
