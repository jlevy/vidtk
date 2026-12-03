/**
 * End to end for `vidtk calibrate` on Chrome, through the real programs: one run filmed
 * by the screencast from the page the package serves, every frame read, and the profile
 * written with the page's record inside the take. Opt-in, since it needs Chrome and
 * ffmpeg: `npm run e2e:gui` sets VIDTK_E2E=1.
 *
 * It holds the pipeline, not the machine's camera: the command exits 0 with a profile,
 * the frames all read, and each control is either measured near its size or recorded as
 * not filmed, with the reason. A camera on a loaded runner can drop a control's frames
 * (CI's macOS and Ubuntu runners each dropped one on 2026-12-03), and the profile's
 * scores, not this test, are where that shows. The one- and two-frame hitches are held to
 * within a frame of their size (the analysers count one a frame long at times, vt-hhor).
 * The four-frame hitch is not held: through the screencast its display gap is about
 * 100 ms, at the frame analysers' still window, so they miss it in some runs (vt-i5hr;
 * docs/project/research/research-2026-12-02-capture-calibration.md).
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
    assert.equal(run.fidelity.readable_pct, 100);
    assert.ok(Math.abs(profile.expected_interval_ms - 1000 / 60) < 1);
    assert.ok(profile.quality.score !== null);
    const controls = Object.fromEntries(run.controls.map((control) => [control.cue, control]));
    // A control the camera did not film is the camera's miss, scored 0 with its reason;
    // one it filmed must be measured.
    const filmed = (cue: string): boolean => {
      const control = controls[cue];
      assert.ok(control !== undefined, `${cue}: not in the profile`);
      if (!control.filmed) {
        assert.notEqual(control.note, '', JSON.stringify(control));
        assert.equal(control.score, 0, JSON.stringify(control));
        return false;
      }
      return true;
    };
    for (const cue of ['hitch1', 'hitch2']) {
      const control = controls[cue];
      if (filmed(cue)) {
        assert.ok(
          control?.measured != null && Math.abs(control.measured - control.expected) <= 1,
          `${cue}: ${JSON.stringify(control)}`,
        );
      }
    }
    for (const cue of ['shift', 'flash']) {
      if (filmed(cue)) {
        assert.equal(controls[cue]?.score, 1, `${cue}: ${JSON.stringify(controls[cue])}`);
      }
    }
  });
});
