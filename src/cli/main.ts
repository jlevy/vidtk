#!/usr/bin/env node
/**
 * vidtk: record real terminal sessions and web GUI takes, replay them in a browser, render
 * them to video, and check the video frame by frame against the recording.
 *
 * Each command lives in `commands/`; shared CLI helpers in `lib/`. The engine modules in
 * `src/` never write to the terminal themselves. `bin.cts` is the installed entry; it
 * loads this module after enabling Node's compile cache.
 */

import { EXIT_INTERRUPTED } from '../core/errors.js';
import { runCli } from './program.js';

/**
 * A reader closing a stream early (`| head`) is not a failure: the exit code stays what
 * the command set, 0 if it set none. Any other stream error is.
 */
export function ignoreClosedReader(stream: NodeJS.WriteStream): void {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') {
      process.exitCode ??= 0;
      return;
    }
    throw error;
  });
}

async function main(argv: string[]): Promise<void> {
  ignoreClosedReader(process.stdout);
  ignoreClosedReader(process.stderr);
  // Ctrl-C ends the run with the conventional 130; the programs vidtk started share the
  // terminal's process group and get the same signal.
  process.once('SIGINT', () => {
    process.exit(EXIT_INTERRUPTED);
  });
  await runCli(argv);
}

await main(process.argv);
