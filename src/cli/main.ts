#!/usr/bin/env node
/**
 * vidtk: record real terminal sessions and web GUI takes, replay them in a browser, render
 * them to video, and check the video frame by frame against the recording.
 *
 * Each command lives in `commands/`; shared CLI helpers in `lib/`. The engine modules in
 * `src/` never write to the terminal themselves.
 */

import { runCli } from './program.js';

async function main(argv: string[]): Promise<void> {
  // A reader closing stdout early (`| head`) is not a failure; any other stream error is.
  process.stdout.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exitCode ??= 0;
      return;
    }
    throw error;
  });
  await runCli(argv);
  // A failed command has said why. If something it started still holds the event loop
  // open, a child's pipe or a socket, exit anyway rather than hang; the timer is
  // unreferenced, so it never delays an exit that would happen without it. It is armed
  // here rather than in runCli, which tests call in-process.
  if (process.exitCode !== undefined && process.exitCode !== 0) {
    setTimeout(() => process.exit(), FAILED_EXIT_GRACE_MS).unref();
  }
}

/** How long a failed command's process may stay up to finish writing before it is ended. */
const FAILED_EXIT_GRACE_MS = 2_000;

await main(process.argv);
