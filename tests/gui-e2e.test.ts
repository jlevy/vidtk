/**
 * End to end for a GUI scenario, through the real programs: `vidtk make` films
 * examples/chrome/tour.yaml in headless Chrome, renders its master, delivers the web MP4, a
 * GIF, WebP, and a still, and every check must pass. `vidtk verify` then passes on the
 * same take on its own, `vidtk audit` reads it, and `vidtk prepare` accepts the
 * deliveries. Opt-in, since it needs Chrome and ffmpeg:
 * `npm run e2e:gui` sets VIDTK_E2E=1.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { pictureHashes } from '../src/core/frames.js';
import { findProgram } from '../src/core/tools.js';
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

  it('makes the example tour, and every check passes', { timeout: 900_000 }, () => {
    const out = join(dir, 'out');
    const made = vidtk(['make', TOUR, '--out', out, '--gif', '--webp', '--still', '--json']);
    assert.equal(made.status, 0, `${made.stderr}\n${made.stdout.slice(0, 4000)}`);
    const result = JSON.parse(made.stdout) as { verify: GuiVerifyResult };
    const failed = result.verify.checks.filter((check) => !check.ok);
    assert.deepEqual(failed, [], JSON.stringify(failed, null, 2));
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
    const checks = (JSON.parse(verified.stdout) as GuiVerifyResult).checks;
    assert.ok(checks.every((check) => check.ok));

    // The example's page shows its busy placeholder while it loads, before the take begins.
    // The page helper saw it in Chrome, so holds and loading checked something and passed,
    // and the audit puts it in the opening, the window before the first step.
    for (const name of ['holds', 'loading']) {
      const check = checks.find((each) => each.name === name);
      assert.doesNotMatch(check?.summary ?? '', /not applicable/, name);
    }
    const audited = vidtk(['--json', 'audit', join(out, 'tour.take')]);
    assert.equal(audited.status, 0, audited.stderr);
    const report = JSON.parse(audited.stdout) as AuditReport;
    assert.equal(report.steps.length, 1 + 7);
    assert.ok((report.steps[0]?.busy_ms['.loading'] ?? 0) > 0, JSON.stringify(report.steps[0]));
    assert.equal(report.totals.busy_steps, 1);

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
  });
});
