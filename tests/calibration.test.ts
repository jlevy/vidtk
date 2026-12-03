import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { it } from 'vitest';
import type { TakeReceiptSummary } from '../src/gui/receipt.js';
import {
  CALIBRATION_TITLE,
  type Calibration,
  calibrationProblems,
  CONTROL_TAKE,
  inspectCalibration,
} from '../src/measure/calibration.js';

const identity = {
  backend: 'chrome' as const,
  camera: { name: 'screencast-jpeg-q90', real_time: true as const, width: 1000, height: 620 },
  window: { width: 1000, height: 620, scale: 1, theme: 'light' },
  engine: 'Chrome test',
  platform: 'test arm64',
};
const receipt: TakeReceiptSummary = {
  kind: 'vidtk.gui-take',
  ok: true,
  failures: [],
  title: CALIBRATION_TITLE,
  backend: identity.backend,
  camera: identity.camera,
  window: identity.window,
  duration_seconds: 2,
  settings: {},
  tools: { chrome: identity.engine },
  machine: { platform: identity.platform },
};
const ready: Calibration = {
  kind: 'vidtk.calibration',
  version: 1,
  status: 'ready',
  capture: identity,
  frames: 10,
  motion_changes: 6,
  blank_ms: 240,
  reasons: [],
};

it('withholds a calibration match when the window, controls, or app capture is incomplete', () => {
  const resized = { ...receipt, window: { ...identity.window, width: 1200 } };
  assert.deepEqual(calibrationProblems(ready, receipt, true), []);
  assert.deepEqual(calibrationProblems(ready, resized, true), [
    'window differs from the calibration capture',
  ]);
  assert.match(calibrationProblems({ ...ready, blank_ms: null }, receipt, true).join(), /controls/);
  assert.match(
    calibrationProblems(ready, { ...receipt, ok: false }, true).join(),
    /incomplete|complete/,
  );
  assert.match(calibrationProblems(ready, receipt, false).join(), /measurable/);
});

it('retains the failure reason before reading frames from a failed control take', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vidtk-failed-calibration-'));
  try {
    const take = join(dir, CONTROL_TAKE);
    mkdirSync(take);
    writeFileSync(
      join(take, 'receipt.json'),
      JSON.stringify({
        ...receipt,
        ok: false,
        failures: ['capture stopped at its write limit'],
      }),
    );
    writeFileSync(join(take, 'track.jsonl'), 'invalid track');
    const report = inspectCalibration(dir);
    assert.equal(report.status, 'failed');
    assert.equal(report.blank_ms, null);
    assert.ok(report.reasons.includes('capture stopped at its write limit'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
