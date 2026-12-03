/**
 * An encoder that reads frames on its standard input, and the one way to feed it: hand
 * `encodeFrames` the work that makes the frames, and it ends the encoder however that
 * work ends. An encoder whose input is never closed waits for more forever, and an open
 * pipe to it keeps Node from exiting, so a capture that failed halfway would print its
 * error and hang.
 */

import { spawn } from '../core/commands.js';
import { basename } from 'node:path';
import { CliError } from '../core/errors.js';

/** Write one frame, waiting while the pipe is full; rejects once the encoder has failed. */
export type SendFrame = (frame: Buffer) => Promise<void>;

/**
 * Start `program` with `args`, reading frames on its standard input, and run `produce`
 * with a function that sends it frames. When `produce` returns, the input is closed and
 * the encoder must exit 0. When `produce` throws, the encoder is killed, and its exit
 * awaited, before the error is thrown on.
 */
export async function encodeFrames<T>(
  program: string,
  args: readonly string[],
  produce: (send: SendFrame) => Promise<T>,
): Promise<T> {
  const child = spawn(program, args, { stdio: ['pipe', 'inherit', 'inherit'] });
  let failed: Error | undefined;
  const closed = new Promise<void>((resolve) => {
    child.once('error', (error) => {
      failed = new CliError(`${basename(program)}: ${error.message}`, 1);
      resolve();
    });
    child.once('close', (code, signal) => {
      if (code !== 0) {
        failed ??= new CliError(
          `${basename(program)} exited with ${signal ?? `status ${String(code)}`}`,
          1,
        );
      }
      resolve();
    });
  });
  const stdin = child.stdin;
  // A write after the encoder died fails with EPIPE; its exit status says why.
  stdin.on('error', () => undefined);
  const send: SendFrame = (frame) => {
    if (failed) {
      return Promise.reject(failed);
    }
    return new Promise((resolve) => {
      if (stdin.write(frame)) {
        resolve();
        return;
      }
      const settle = (): void => {
        stdin.off('drain', settle);
        stdin.off('close', settle);
        resolve();
      };
      stdin.on('drain', settle);
      stdin.on('close', settle);
    });
  };

  let result: T;
  try {
    result = await produce(send);
  } catch (error) {
    stdin.destroy();
    child.kill('SIGKILL');
    await closed;
    throw error;
  }
  stdin.end();
  await closed;
  if (failed) {
    throw failed;
  }
  return result;
}
