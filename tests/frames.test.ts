/**
 * src/core/frames.ts and the track (src/core/track.ts): where an event's change must show,
 * how change is read from a master, and the disk policy of a take. Pruning decodes real
 * frames with ffmpeg and skips without it.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import {
  changedFramesByHash,
  expectedChangeFrames,
  firstFrameAtOrAfter,
  parseChangedFrames,
  pruneRepeatedFrames,
} from '../src/core/frames.js';
import { whichProgram } from '../src/core/tools.js';
import { ofKind, readTrack, Track } from '../src/core/track.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-frames-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('frame mapping', () => {
  it('puts an event in the first frame at or after it, by the renderer’s comparison', () => {
    assert.equal(firstFrameAtOrAfter(1.95, 60), 117);
    assert.equal(firstFrameAtOrAfter(1.9500000000000002, 60), 118);
    assert.equal(firstFrameAtOrAfter(0, 60), 0);
    assert.equal(firstFrameAtOrAfter(0.001, 60), 1);
  });

  it('ignores frame 0, which has no predecessor to differ from', () => {
    assert.deepEqual([...expectedChangeFrames([0, 0.5], 60)], [30]);
  });

  it('reads tblend metadata as the later frame of each changed pair', () => {
    const metadata =
      'frame:0    pts:0\nlavfi.signalstats.YMAX=0\nframe:1    pts:1\nlavfi.signalstats.YMAX=212\n';
    assert.deepEqual([...parseChangedFrames(metadata)], [2]);
  });

  it('reads framehash output as the frames whose hash differs from the one before', () => {
    const framehash = [
      '#format: frame checksums',
      '0,          0,          0,        1,   180000, aaa',
      '0,          1,          1,        1,   180000, aaa',
      '0,          2,          2,        1,   180000, bbb',
      '0,          3,          3,        1,   180000, aaa',
      '',
    ].join('\n');
    const { changed, frames } = changedFramesByHash(framehash);
    assert.deepEqual([...changed], [2, 3]);
    assert.equal(frames, 4);
  });
});

describe('the track', () => {
  it('writes the take record first, then every record in time order, ties as added', () => {
    const track = new Track(1_000_000);
    track.add(1_002_000, 'caption', { step: 1, text: 'b' });
    track.add(1_000_500, 'chapter', { title: 'a' });
    track.add(1_002_000, 'caption', { step: 2, text: 'c' });
    track.add(999_000, 'frame', { file: 'early.png', bytes: 1 });
    const file = join(root, 'track.jsonl');
    track.write(file, {
      t: 0,
      kind: 'take',
      title: 'T',
      window: { width: 2, height: 2, scale: 1 },
    });
    const records = readTrack(file);
    assert.deepEqual(
      records.map((record) => [record.kind, record.t]),
      [
        ['take', 0],
        ['frame', -1],
        ['chapter', 0.5],
        ['caption', 2],
        ['caption', 2],
      ],
    );
    assert.deepEqual(
      ofKind(records, 'caption').map((caption) => caption.text),
      ['b', 'c'],
    );
  });

  it('refuses a record its kind’s schema does not allow, naming the line', () => {
    const file = join(root, 'bad.jsonl');
    const track = new Track(0);
    track.add(0, 'caption', { step: 'one', text: 'x' });
    track.write(file, {
      t: 0,
      kind: 'take',
      title: 'T',
      window: { width: 2, height: 2, scale: 1 },
    });
    assert.throws(() => readTrack(file), /bad\.jsonl:2: a caption record: step/);
  });
});

const ffmpeg = whichProgram('ffmpeg');

describe.skipIf(ffmpeg === undefined)('pruning a take’s frames (ffmpeg)', () => {
  /** Write a one-colour PNG; `level` changes its bytes but not its picture. */
  const frame = (dir: string, file: string, color: string, level: number) => {
    execFileSync(ffmpeg!, [
      ...['-v', 'error', '-f', 'lavfi', '-i', `color=${color}:s=16x8`, '-frames:v', '1'],
      ...['-compression_level', String(level), join(dir, file)],
    ]);
    return { file, bytes: statSync(join(dir, file)).size };
  };

  it('deletes a frame whose picture repeats the one before, and only that', async () => {
    const dir = mkdtempSync(join(root, 'take-'));
    const frames = [
      frame(dir, '0.png', 'white', 0),
      frame(dir, '1.png', 'white', 9),
      frame(dir, '2.png', 'black', 0),
      frame(dir, '3.png', 'white', 0),
    ];
    const pruned = await pruneRepeatedFrames(dir, frames);
    assert.deepEqual(
      pruned.kept.map((kept) => kept.file),
      ['0.png', '2.png', '3.png'],
      'a picture that comes back after another is a change, and stays',
    );
    assert.equal(pruned.dropped, 1);
    assert.equal(existsSync(join(dir, '1.png')), false);
    assert.deepEqual(readdirSync(dir).sort(), ['0.png', '2.png', '3.png']);
    assert.equal(pruned.kept[0]?.picture, pruned.kept[2]?.picture);
    assert.notEqual(pruned.kept[0]?.picture, pruned.kept[1]?.picture);
    const total = frames.reduce((sum, f) => sum + f.bytes, 0);
    assert.equal(pruned.bytes_before, total);
    assert.equal(pruned.bytes_after, total - frames[1]!.bytes);
  });

  it('says so when ffmpeg cannot decode a frame, and deletes nothing', async () => {
    const dir = mkdtempSync(join(root, 'take-'));
    const frames = [frame(dir, '0.png', 'white', 0), { file: 'missing.png', bytes: 1 }];
    await assert.rejects(
      pruneRepeatedFrames(dir, frames),
      /ffmpeg could not decode the frames|ffmpeg decoded 1 of 2 frames/,
    );
    assert.deepEqual(readdirSync(dir), ['0.png']);
  });
});
