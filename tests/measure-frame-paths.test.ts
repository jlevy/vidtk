import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { analysisGrid, frameDirectory, frameImagePath } from '../src/measure/decode.js';

it('uses only named regular images inside the take’s real frame directory', () => {
  const take = mkdtempSync(join(tmpdir(), 'vidtk-measure-paths-'));
  try {
    const frames = join(take, 'frames');
    const image = join(frames, '000001.png');
    mkdirSync(frames);
    cpSync(join(PACKAGE_ROOT, 'tests/fixtures/embed/demo.png'), image);
    writeFileSync(join(frames, '000003.png'), 'sample text');
    symlinkSync(image, join(frames, '000002.png'));
    assert.equal(frameDirectory(take), frames);
    assert.equal(frameImagePath(frames, '000001.png'), image);
    assert.throws(() => frameImagePath(frames, 'extras/000001.png'), /invalid frame name/);
    assert.throws(() => frameImagePath(frames, '000002.png'), /regular file/);
    assert.throws(() => frameImagePath(frames, '000003.png'), /not a valid PNG or JPEG/);
    const linked = join(take, 'linked');
    mkdirSync(linked);
    symlinkSync(frames, join(linked, 'frames'));
    assert.throws(() => frameDirectory(linked), /frame directory/);
  } finally {
    rmSync(take, { recursive: true, force: true });
  }
});

it('rejects invalid measurement dimensions and scale', () => {
  assert.throws(() => analysisGrid({ width: 0, height: 10 }, 1, 2), /measurement grid/);
  assert.throws(() => analysisGrid({ width: 10, height: 10 }, 0, 2), /measurement grid/);
  assert.throws(
    () => analysisGrid({ width: 10, height: 10 }, Number.MIN_VALUE, 2),
    /measurement grid/,
  );
});
