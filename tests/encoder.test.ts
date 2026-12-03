/**
 * The encoder pipe ends however the frames end: a capture that fails halfway must not
 * leave an encoder waiting on an open input, which keeps vidtk from exiting.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { encodeFrames } from '../src/render/encoder.js';

/** A stand-in encoder that writes its pid to `pidFile`, reads its input, and never exits on its own. */
const stubborn = (pidFile: string): string[] => [
  '-e',
  `require('node:fs').writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));` +
    'process.stdin.resume(); setInterval(() => {}, 1000);',
];

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

describe('encodeFrames', () => {
  it('kills an encoder that would wait forever when making the frames fails', async () => {
    const pidFile = join(mkdtempSync(join(tmpdir(), 'vidtk-encoder-')), 'pid');
    await assert.rejects(
      encodeFrames(process.execPath, stubborn(pidFile), async (send) => {
        while (!existsSync(pidFile) || readFileSync(pidFile, 'utf8') === '') {
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        await send(Buffer.alloc(64));
        throw new Error('Page.captureScreenshot: no answer from Chrome');
      }),
      /no answer from Chrome/,
    );
    assert.equal(alive(Number(readFileSync(pidFile, 'utf8'))), false, 'the encoder is gone');
  });

  it('closes the input and returns what made the frames when the encoder exits 0', async () => {
    const drain = ['-e', "process.stdin.on('data', () => {}).on('end', () => process.exit(0));"];
    const count = await encodeFrames(process.execPath, drain, async (send) => {
      for (let i = 0; i < 3; i++) {
        await send(Buffer.alloc(1 << 16));
      }
      return 3;
    });
    assert.equal(count, 3);
  });

  it('reports an encoder that failed by its exit status', async () => {
    const failing = ['-e', "process.stdin.on('data', () => {}).on('end', () => process.exit(3));"];
    await assert.rejects(
      encodeFrames(process.execPath, failing, async (send) => {
        await send(Buffer.alloc(8));
      }),
      /exited with status 3/,
    );
  });
});
