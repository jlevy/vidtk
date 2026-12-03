/**
 * End to end for a GUI scenario, through the real programs: `vidtk make` films
 * examples/chrome/tour.yaml in headless Chrome, renders its master, delivers the web MP4, a
 * GIF, WebP, and a still, and every check must pass. `vidtk verify` then passes on the
 * same take on its own, `vidtk audit` reads it, `vidtk prepare` accepts the deliveries,
 * and a retake replaces the take the audit measured. Opt-in, since it needs Chrome and
 * ffmpeg: `npm run e2e:gui` sets VIDTK_E2E=1.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { composeStage } from '../src/core/composition.js';
import { pictureHashes } from '../src/core/frames.js';
import { findProgram } from '../src/core/tools.js';
import { METRICS_FILE } from '../src/measure/take.js';
import type { PrepareResult } from '../src/publish/prepare.js';
import type { AuditReport } from '../src/verify/audit.js';
import type { GuiVerifyResult } from '../src/verify/gui.js';

const enabled = process.env.VIDTK_E2E === '1';
const CLI = join(import.meta.dirname, '..', 'dist', 'src', 'cli', 'main.js');
const TOUR = join(import.meta.dirname, '..', 'examples', 'chrome', 'tour.yaml');

const vidtk = (args: string[]): { status: number | null; stdout: string; stderr: string } =>
  spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 });

describe.skipIf(!enabled)('GUI make and verify in Chrome (VIDTK_E2E=1)', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vidtk-gui-e2e-'));
  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('hashes one picture for each PNG frame, equal pictures equal', async () => {
    // A stepping take's PNG frames once hashed to 3 lines of 424 (src/core/frames.ts).
    const frames = join(dir, 'pictures');
    const colours = ['red', 'red', 'blue', 'red', 'green'];
    mkdirSync(frames, { recursive: true });
    colours.forEach((colour, index) => {
      spawnSync(findProgram('ffmpeg'), [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${colour}:s=32x32`,
        '-frames:v',
        '1',
        '-y',
        join(frames, `${String(index)}.png`),
      ]);
    });
    const hashes = await pictureHashes(
      frames,
      colours.map((_, index) => `${String(index)}.png`),
    );
    assert.equal(hashes.length, colours.length);
    assert.equal(hashes[0], hashes[1]);
    assert.equal(hashes[0], hashes[3]);
    assert.notEqual(hashes[0], hashes[2]);
    assert.notEqual(hashes[2], hashes[4]);
  });

  it('uses the captured pixel size to find damage at a fractional scale', () => {
    const take = join(dir, 'fractional-scale.take');
    const frames = join(take, 'frames');
    mkdirSync(frames, { recursive: true });
    for (const colour of ['red', 'blue']) {
      const result = spawnSync(findProgram('ffmpeg'), [
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=c=${colour}:s=6x6`,
        '-frames:v',
        '1',
        join(frames, `${colour}.png`),
      ]);
      assert.equal(result.status, 0, result.stderr.toString());
    }
    const records = [
      {
        t: 0,
        kind: 'take',
        title: 'Fractional scale',
        window: { width: 5, height: 5, scale: 1.25 },
      },
      { t: 0, kind: 'frame', file: 'red.png' },
      { t: 0, kind: 'zoom', rect: { x: 0, y: 0, w: 3, h: 3 }, scale: 2 },
      { t: 1, kind: 'frame', file: 'blue.png' },
      { t: 2, kind: 'end' },
    ];
    writeFileSync(
      join(take, 'track.jsonl'),
      `${records.map((record) => JSON.stringify(record)).join('\n')}\n`,
    );
    assert.deepEqual(composeStage(take).frames[1]?.damage, { x: 0, y: 0, w: 4.8, h: 4.8 });
  });

  it('makes and verifies the example tour', { timeout: 900_000 }, () => {
    const out = join(dir, 'out');
    const made = vidtk(['make', TOUR, '--out', out, '--gif', '--webp', '--still', '--json']);
    assert.equal(made.status, 0, `${made.stderr}\n${made.stdout.slice(0, 4000)}`);
    const result = JSON.parse(made.stdout) as { verify: GuiVerifyResult };
    const failed = result.verify.checks.filter((check) => !check.ok);
    assert.deepEqual(failed, [], JSON.stringify(failed, null, 2));
    assert.deepEqual(
      result.verify.checks.filter((check) => check.applicable === false).map((check) => check.name),
      ['holds', 'loading'],
    );
    assert.deepEqual(
      result.verify.checks.map((check) => check.name),
      [
        'waits',
        'input',
        'holds',
        'loading',
        'frames',
        'cursor',
        'captions',
        'hygiene',
        'delivery',
        'still',
      ],
    );
    for (const file of [
      'tour.take/track.jsonl',
      'tour.take/receipt.json',
      'tour.master.mp4',
      'tour.composite.jsonl',
      'tour.mp4',
      'tour.mp4.json',
      'tour.gif',
      'tour.gif.json',
      'tour.webp',
      'tour.webp.json',
      'tour.png',
      'tour.png.json',
    ]) {
      assert.ok(existsSync(join(out, file)), `${file} is missing`);
    }

    // The same take and master verify on their own, as a person would run it.
    const verified = vidtk([
      'verify',
      join(out, 'tour.take'),
      join(out, 'tour.master.mp4'),
      '--still',
      join(out, 'tour.png'),
      '--json',
    ]);
    assert.equal(verified.status, 0, verified.stdout.slice(0, 4000));
    assert.equal((JSON.parse(verified.stdout) as GuiVerifyResult).ok, true);

    // The example shows no busy state: the audit has a window for the opening and each step.
    const audited = vidtk(['--json', 'audit', join(out, 'tour.take')]);
    assert.equal(audited.status, 0, audited.stderr);
    const report = JSON.parse(audited.stdout) as AuditReport;
    assert.equal(report.steps.length, 1 + 7);
    assert.equal(report.totals.busy_steps, 0);

    const prepared = vidtk([
      'prepare',
      TOUR,
      '--out',
      out,
      '--set',
      'publish.fallback=gif',
      '--json',
    ]);
    assert.equal(prepared.status, 0, prepared.stderr);
    const set = JSON.parse(prepared.stdout) as PrepareResult;
    assert.deepEqual(
      set.members.map(({ role }) => role),
      ['webp', 'gif', 'still', 'video', 'manifest'],
    );

    // The audit wrote its metrics into the take; a retake, the guide's next step, replaces
    // the take and its metrics with it.
    const take = join(out, 'tour.take');
    assert.ok(existsSync(join(take, METRICS_FILE)));
    const retaken = vidtk(['take', TOUR, '--output', take, '--json']);
    assert.equal(retaken.status, 0, retaken.stderr);
    assert.ok(!existsSync(join(take, METRICS_FILE)), 'no stale metrics beside the new take');
  });
});
