/**
 * End to end for `vidtk calibrate` on Chrome, through the real programs: one run filmed
 * by the screencast from the page the package serves, every frame read, and the profile
 * written with the page's record inside the take. Opt-in, since it needs Chrome and
 * ffmpeg: `npm run e2e:gui` sets VIDTK_E2E=1.
 *
 * It holds the pipeline, not the machine's camera: the command exits 0 with a profile,
 * the frames all read, and every control the page injects is in the profile with a score
 * and a reason. How near each control came to its size is the profile's to report: a
 * loaded runner can drop a control's frames, or stretch the page's own block past what
 * was injected (CI's runners did both on 2026-12-03), and the scores are where that shows.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import type { RunProfile } from '../src/measure/calibration.js';
import type { CalibrationProfile } from '../src/measure/quality.js';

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
    assert.equal(result.status, 0, result.stderr);
    const profile = JSON.parse(
      readFileSync(join(dir, 'calibration.json'), 'utf8'),
    ) as CalibrationProfile<RunProfile>;
    const [run] = profile.runs;
    assert.ok(run !== undefined, result.stderr);
    assert.equal(profile.kind, 'vidtk.calibration');
    assert.ok(existsSync(join(dir, 'run-1.take', 'page-record.json')));
    assert.ok(run.fidelity.readable_pct > 0, JSON.stringify(run.fidelity));
    assert.ok(Math.abs(profile.expected_interval_ms - 1000 / 60) < 1);
    assert.ok(profile.quality.score !== null);
    const controls = Object.fromEntries(run.controls.map((control) => [control.cue, control]));
    for (const cue of ['hitch1', 'hitch2', 'hitch4', 'shift', 'flash']) {
      const control = controls[cue];
      assert.ok(control !== undefined, `${cue}: not in the profile`);
      assert.ok(control.score >= 0 && control.score <= 1, JSON.stringify(control));
      assert.notEqual(control.note, '', JSON.stringify(control));
    }
  });
});
