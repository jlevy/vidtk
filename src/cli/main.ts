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
}

await main(process.argv);
