/**
 * End to end for `vidtk calibrate` on Chrome, through the real programs: one run filmed
 * by the screencast from the page the package serves, every frame read, and the profile
 * written. Opt-in, since it needs Chrome and ffmpeg: `npm run e2e:gui` sets VIDTK_E2E=1.
 *
 * It holds what every measured run showed: the frames all read, the camera delivered over
 * its floor, and the one- and two-frame hitches, the layout shift, and the flash were
 * found. The four-frame hitch is not held: through the screencast its display gap is about
 * 100 ms, at the frame analysers' still window, so they miss it in some runs
 * (docs/project/research/research-2026-12-02-capture-calibration.md), and the verdict says
 * so when they do.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import type { CalibrationProfile, RunProfile } from '../src/measure/calibration.js';
import { DELIVERED_FLOOR_PCT } from '../src/measure/calibration.js';

const enabled = process.env.VIDTK_E2E === '1';
const CLI = join(import.meta.dirname, '..', 'dist', 'src', 'cli', 'main.js');

describe.skipIf(!enabled)('calibrate Chrome’s screencast (VIDTK_E2E=1)', () => {
  let dir = '';
  afterAll(() => {
    if (dir !== '') {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('films one run, reads every frame, and finds the controls', { timeout: 240_000 }, () => {
    dir = mkdtempSync(join(tmpdir(), 'vidtk-calibrate-'));
    const result = spawnSync(
      process.execPath,
      [CLI, 'calibrate', '--out', dir, '--repeats', '1', '--no-overhead'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 },
    );
    const profile = JSON.parse(
      readFileSync(join(dir, 'calibration.json'), 'utf8'),
    ) as CalibrationProfile<RunProfile>;
    const [run] = profile.runs;
    assert.ok(run !== undefined, result.stderr);
    assert.equal(profile.kind, 'vidtk.calibration');
    assert.equal(run.fidelity.readable_pct, 100);
    assert.ok(run.holds.delivered_pct >= DELIVERED_FLOOR_PCT, JSON.stringify(run.holds));
    assert.ok(Math.abs(profile.expected_interval_ms - 1000 / 60) < 1);
    const found = Object.fromEntries(run.controls.map((control) => [control.cue, control.found]));
    for (const cue of ['hitch1', 'hitch2', 'shift', 'flash']) {
      assert.equal(found[cue], true, `${cue}: ${JSON.stringify(run.controls)}`);
    }
    // Only the four-frame hitch may fail the verdict.
    const others = profile.verdict.reasons.filter((reason) => !reason.includes('hitch4'));
    assert.deepEqual(others, []);
    assert.equal(result.status, profile.verdict.ok ? 0 : 1);
  });
});
