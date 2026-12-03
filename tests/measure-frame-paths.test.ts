import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import { frameDirectory, frameImagePath } from '../src/measure/decode.js';

it('uses only named regular images inside the take’s real frame directory', () => {
  const take = mkdtempSync(join(tmpdir(), 'vidtk-measure-paths-'));
  try {
    const frames = join(take, 'frames');
    const image = join(frames, '000001.png');
    mkdirSync(frames);
    writeFileSync(image, '');
    symlinkSync(image, join(frames, '000002.png'));
    assert.equal(frameDirectory(take), frames);
    assert.equal(frameImagePath(frames, '000001.png'), image);
    assert.throws(() => frameImagePath(frames, 'extras/000001.png'), /invalid frame name/);
    assert.throws(() => frameImagePath(frames, '000002.png'), /regular file/);
    const linked = join(take, 'linked');
    mkdirSync(linked);
    symlinkSync(frames, join(linked, 'frames'));
    assert.throws(() => frameDirectory(linked), /frame directory/);
  } finally {
    rmSync(take, { recursive: true, force: true });
  }
});
