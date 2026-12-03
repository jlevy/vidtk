/**
 * End to end for a GUI scenario, through the real programs: `vidtk make` films
 * examples/chrome/tour.yaml in headless Chrome, renders its master, delivers the web MP4, a
 * GIF, WebP, and a still, and every check must pass. `vidtk verify` then passes on the
 * same take on its own, `vidtk audit` reads it, `vidtk prepare` accepts the deliveries,
 * and a retake replaces the take the audit measured. Opt-in, since it needs Chrome and
 * ffmpeg: `npm run e2e:gui` sets VIDTK_E2E=1.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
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

/** A port nothing listens on, from the system. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
  assert.ok(typeof address === 'object' && address !== null);
  return address.port;
}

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
  it(
    'ends a take whose frames cannot be written in an error, with Chrome, its profile, and the server stopped',
    { timeout: 120_000 },
    async () => {
      // The example on a port of its own, so its server is told apart from any other.
      const example = join(dir, 'unwritable');
      cpSync(join(import.meta.dirname, '..', 'examples', 'chrome'), example, { recursive: true });
      const port = await freePort();
      const tour = join(example, 'tour.yaml');
      const serverScript = `serve-${randomUUID()}.mjs`;
      renameSync(join(example, 'serve.mjs'), join(example, serverScript));
      const scenario = readFileSync(tour, 'utf8')
        .replaceAll('47321', String(port))
        .replace('node serve.mjs ', `node ${serverScript} `);
      writeFileSync(tour, scenario);
      // Chrome's profile goes under this TMPDIR, so the test knows which Chrome is the take's.
      const temporary = join(dir, 'unwritable-tmp');
      mkdirSync(temporary);
      const takes = join(dir, 'unwritable-takes');
      mkdirSync(takes);
      const child = spawn(process.execPath, [CLI, 'take', tour, '-o', join(takes, 'tour.take')], {
        env: { ...process.env, TMPDIR: temporary },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      let stdout = '';
      let stderr = '';
      child.stdout.on('data', (chunk: Buffer) => {
        stdout += chunk.toString();
      });
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      // Closed, not only exited, so every line it wrote has been read.
      const exited = new Promise<number | null>((resolve) => child.once('close', resolve));
      const profiles = (): string[] =>
        readdirSync(temporary).filter((name) => name.startsWith('vidtk-chrome-'));
      const processes = (text: string): number[] =>
        execFileSync('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf8' })
          .split('\n')
          .filter((line) => line.includes(text))
          .map((line) => Number.parseInt(line.trim(), 10));
      const stopFixtureProcesses = (marker: string): void => {
        for (const pid of processes(marker)) {
          if (!processes(marker).includes(pid)) {
            continue;
          }
          try {
            process.kill(pid, 'SIGKILL');
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
              throw error;
            }
          }
        }
      };
      const chromeProfilePrefix = join(temporary, 'vidtk-chrome-');
      let sawChrome = false;
      let blockedFrames = false;
      try {
        let code: number | null | undefined;
        void exited.then((status) => {
          code = status;
        });
        const deadline = Date.now() + 90_000;
        while (code === undefined && Date.now() < deadline) {
          sawChrome ||= processes(chromeProfilePrefix).length > 0;
          if (!blockedFrames) {
            const frames = readdirSync(takes)
              .map((name) => join(takes, name, 'frames'))
              .find((path) => existsSync(path) && readdirSync(path).length > 0);
            if (frames !== undefined) {
              renameSync(frames, `${frames}.saved`);
              writeFileSync(frames, '');
              blockedFrames = true;
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.notEqual(code, undefined, 'the take did not exit before the deadline');
        assert.ok(blockedFrames, 'the take wrote no frame before it ended');
        assert.ok(sawChrome, 'no Chrome was seen with the take’s profile');
        assert.equal(code, 1, `${stdout}\n${stderr}`);
        // The take ran to its end and reports the camera's failure, as any failed take.
        assert.match(stdout, /take failed/);
        assert.match(stdout, /camera: .*(EEXIST|ENOTDIR|ENOENT)/);
        assert.doesNotMatch(stderr, /^\s+at /m, 'vidtk crashed instead of failing the take');
        assert.deepEqual(processes(chromeProfilePrefix), [], 'the take’s Chrome outlived it');
        assert.deepEqual(profiles(), [], 'the take’s Chrome profile was left behind');
        assert.deepEqual(processes(serverScript), [], 'the scenario’s server outlived the take');
      } finally {
        child.kill('SIGKILL');
        stopFixtureProcesses(chromeProfilePrefix);
        stopFixtureProcesses(serverScript);
      }
    },
  );
});
