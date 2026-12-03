/**
 * End to end for a GUI scenario, through the real programs: `vidtk make` films
 * examples/chrome/tour.yaml in headless Chrome, renders its master, delivers the web MP4, a
 * GIF, WebP, and a still, and every check must pass. `vidtk verify` then passes on the
 * same take on its own, `vidtk audit` reads it, and `vidtk prepare` accepts the
 * deliveries. A take whose frames cannot be written ends in an error, and stops its
 * Chrome, that Chrome's profile, and the scenario's server. Opt-in, since it needs Chrome
 * and ffmpeg:
 * `npm run e2e:gui` sets VIDTK_E2E=1.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:net';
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
  it(
    'ends a take whose frames cannot be written in an error, with Chrome, its profile, and the server stopped',
    { timeout: 300_000 },
    async () => {
      // The example on a port of its own, so its server is told apart from any other.
      const example = join(dir, 'unwritable');
      cpSync(join(import.meta.dirname, '..', 'examples', 'chrome'), example, { recursive: true });
      const port = await freePort();
      const tour = join(example, 'tour.yaml');
      writeFileSync(tour, readFileSync(tour, 'utf8').replaceAll('47321', String(port)));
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
      const chromes = new Set<number>();
      const profiles = (): string[] =>
        readdirSync(temporary).filter((name) => name.startsWith('vidtk-chrome-'));
      const processes = (text: string): number[] =>
        execFileSync('ps', ['-A', '-o', 'pid=,command='], { encoding: 'utf8' })
          .split('\n')
          .filter((line) => line.includes(text))
          .map((line) => Number.parseInt(line.trim(), 10));
      const alive = (pid: number): boolean => {
        try {
          process.kill(pid, 0);
          return true;
        } catch {
          return false;
        }
      };
      let frames: string | null = null;
      try {
        // Once the camera has written a frame, its directory turns read-only, as a full
        // disk would refuse the next.
        let code: number | null | undefined;
        void exited.then((status) => {
          code = status;
        });
        while (code === undefined) {
          for (const profile of profiles()) {
            for (const pid of processes(join(temporary, profile))) {
              chromes.add(pid);
            }
          }
          if (frames === null) {
            const found = readdirSync(takes)
              .map((name) => join(takes, name, 'frames'))
              .find((path) => existsSync(path) && readdirSync(path).length > 0);
            if (found !== undefined) {
              frames = found;
              chmodSync(frames, 0o500);
            }
          }
          await new Promise((resolve) => setTimeout(resolve, 100));
        }
        assert.ok(frames !== null, 'the take wrote no frame before it ended');
        assert.ok(chromes.size > 0, 'no Chrome was seen with the take’s profile');
        assert.equal(code, 1, `${stdout}\n${stderr}`);
        // The take ran to its end and reports the camera's failure, as any failed take.
        assert.match(stdout, /take failed/);
        assert.match(stdout, /camera: .*(EACCES|permission denied)/i);
        assert.doesNotMatch(stderr, /^\s+at /m, 'vidtk crashed instead of failing the take');
        assert.deepEqual([...chromes].filter(alive), [], 'the take’s Chrome outlived it');
        assert.deepEqual(profiles(), [], 'the take’s Chrome profile was left behind');
        assert.deepEqual(
          processes(`serve.mjs site ${String(port)}`).filter(alive),
          [],
          'the scenario’s server outlived the take',
        );
      } finally {
        // Whatever this test started stops with it, whether or not vidtk stopped it.
        child.kill('SIGKILL');
        for (const pid of [...chromes, ...processes(`serve.mjs site ${String(port)}`)]) {
          if (alive(pid)) {
            process.kill(pid, 'SIGKILL');
          }
        }
        if (frames !== null) {
          chmodSync(frames, 0o700);
        }
      }
    },
  );
});
