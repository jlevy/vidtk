/**
 * `vidtk calibrate`'s profile (src/measure/calibration.ts, src/calibrate/): measured on the
 * committed fixture (`tests/fixtures/calibration/`, one real Chrome step with its frames at
 * the analysis size, read in-process with no ffmpeg), then with misses, repeats, and partial
 * frames injected into it; the verdict and bracketing on profiles built from it; the
 * terminal profile on a synthetic cast; and the calibration scenario held equal to the
 * example a person takes by hand.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, it } from 'vitest';
import { parse } from 'yaml';
import { readSnapshot, readTakeFrames } from '../src/calibrate/measure.js';
import {
  CALIBRATION_HOLD_S,
  CALIBRATION_STEPS,
  CALIBRATION_TARGETS,
  CALIBRATION_WINDOW,
} from '../src/calibrate/scenario.js';
import {
  profileTerminalRun,
  TERMINAL_ERROR_FLOOR_MS,
  terminalProfile,
} from '../src/calibrate/terminal.js';
import { ofKind, readTrack, type TrackRecord } from '../src/core/track.js';
import {
  bracket,
  DELIVERED_FLOOR_PCT,
  guiProfile,
  holdsOf,
  measureOf,
  profileRun,
  type RunInput,
  type RunProfile,
} from '../src/measure/calibration.js';
import { stepMetricLines } from '../src/measure/report.js';
import { readPng } from '../src/measure/rgb.js';
import { encodePng } from '../scripts/calibration-fixture.js';
import { measureFixture } from '../scripts/measure-fixtures.js';

const FIXTURE = join(import.meta.dirname, 'fixtures', 'calibration');
const TAKE = join(FIXTURE, 'run-1.take');
const EXAMPLE = join(import.meta.dirname, '..', 'examples', 'calibrate', 'calibrate.yaml');

let base: RunInput;
let baseline: RunProfile;

beforeAll(async () => {
  const snapshot = readSnapshot(join(FIXTURE, 'run-1.snapshot.json'));
  const records = readTrack(join(TAKE, 'track.jsonl'));
  const { decoded, sequence } = await readTakeFrames(TAKE, records, snapshot);
  base = { run: 1, snapshot, records, decoded, sequence, off: null };
  baseline = profileRun(base);
});

/** The input with the decoded frames at `drop` removed, from the track and frames too. */
function without(input: RunInput, drop: ReadonlySet<number>): RunInput {
  const frames = ofKind(input.records, 'frame');
  const gone = new Set<TrackRecord>(frames.filter((_, i) => drop.has(i)));
  return {
    ...input,
    records: input.records.filter((record) => !gone.has(record)),
    decoded: input.decoded.filter((_, i) => !drop.has(i)),
    sequence: { ...input.sequence!, frames: input.sequence!.frames.filter((_, i) => !drop.has(i)) },
  };
}

/** The places in the take of `count` consecutive frames from the middle of the step's hold. */
function midHold(input: RunInput, count: number): number[] {
  const [from, to] = holdsOf(input.records)[0]!;
  const mid = (from + to) / 2;
  const first = input.decoded.findIndex((frame) => frame.t_ms >= mid);
  return Array.from({ length: count }, (_, i) => first + i);
}

describe('calibration profile on the fixture', () => {
  it('reads every frame and measures the camera at its rate', () => {
    assert.equal(baseline.fidelity.readable_pct, 100);
    assert.equal(baseline.holds.delivered_pct, 100);
    assert.equal(baseline.holds.longest_miss, 0);
    assert.equal(baseline.holds.repeated, 0);
    assert.ok(Math.abs(baseline.refresh.barcode_interval_ms! - 1000 / 60) < 0.5);
    // The screencast's frames came about 26 ms after the page drew them, give or take 3.
    assert.ok(baseline.timestamp_error_ms.median! > 20 && baseline.timestamp_error_ms.median! < 35);
  });

  it('finds the two-frame hitch, and sizes it from the display gap', () => {
    const [hitch] = baseline.controls;
    assert.equal(hitch?.cue, 'hitch2');
    assert.equal(hitch.filmed, true);
    assert.equal(hitch.found, true);
    assert.equal(hitch.expected, 2);
    assert.equal(hitch.camera_measured, 2);
  });

  it('counts frames the camera missed in a hold as dropped, and their longest run', () => {
    const drop = midHold(base, 3);
    const profile = profileRun(without(base, new Set(drop)));
    const pageFrames = baseline.holds.page_frames;
    assert.equal(profile.holds.dropped, 3);
    assert.equal(profile.holds.longest_miss, 3);
    assert.equal(
      profile.holds.delivered_pct,
      Math.round((1000 * (pageFrames - 3)) / pageFrames) / 10,
    );
    assert.equal(profile.holds.page_frames, pageFrames);
  });

  it('counts a page frame filmed twice as a repeat, kept or pruned', () => {
    const [at] = midHold(base, 1);
    const copy = { ...base.decoded[at!]!, t_ms: base.decoded[at!]!.t_ms + 8, index: null };
    const kept = profileRun({
      ...base,
      decoded: [...base.decoded.slice(0, at! + 1), copy, ...base.decoded.slice(at! + 1)],
      sequence: {
        ...base.sequence!,
        frames: [
          ...base.sequence!.frames.slice(0, at! + 1),
          { ...base.sequence!.frames[at!]!, t_ms: copy.t_ms },
          ...base.sequence!.frames.slice(at! + 1),
        ],
      },
    });
    assert.equal(kept.holds.repeated, 1);
    assert.equal(kept.holds.dropped, 0);
    // A repeat the take pruned leaves a gap in the camera's frame numbers.
    const pruned = profileRun({
      ...base,
      decoded: base.decoded.map((frame, i) =>
        i > at! && frame.index !== null ? { ...frame, index: frame.index + 1 } : frame,
      ),
    });
    assert.equal(pruned.holds.repeated, 1);
  });

  it('counts a frame that does not read as partial, and its page frame as missed', () => {
    const [at] = midHold(base, 1);
    const profile = profileRun({
      ...base,
      decoded: base.decoded.map((frame, i) =>
        i === at ? { ...frame, id: null, unreadable: 'split cell' } : frame,
      ),
    });
    assert.equal(profile.holds.partial, 1);
    assert.equal(profile.holds.dropped, 1);
    assert.ok(profile.fidelity.readable_pct < 100);
  });
});

describe('calibration verdict and bracketing', () => {
  const about = {
    backend: 'chrome',
    camera: 'screencast-jpeg-q90',
    window: { ...CALIBRATION_WINDOW, scale: 2 },
    engine: null,
  };

  it('passes a run that delivered, read, and found its control', () => {
    const profile = guiProfile([baseline], { ...about, takeFailures: [[]] });
    assert.deepEqual(profile.verdict, { ok: true, reasons: [] });
    assert.equal(profile.expected_interval_ms, baseline.refresh.barcode_interval_ms);
  });

  it('fails a run under the delivered floor, or one that missed a control', () => {
    const slow = structuredClone(baseline);
    slow.holds.delivered_pct = DELIVERED_FLOOR_PCT - 1;
    const missed = structuredClone(baseline);
    missed.run = 2;
    missed.controls[0]!.found = false;
    missed.controls[0]!.note = 'no stall';
    const profile = guiProfile([slow, missed], { ...about, takeFailures: [[], ['a step failed']] });
    assert.equal(profile.verdict.ok, false);
    assert.deepEqual(profile.verdict.reasons, [
      'run 2: the take failed: a step failed',
      `run 1: the camera delivered ${String(DELIVERED_FLOOR_PCT - 1)}% of the page's frames during holds, under the floor of ${String(DELIVERED_FLOOR_PCT)}%`,
      'run 2: the hitch2 control was filmed but not found: no stall',
    ]);
  });

  it('marks a run unstable when two profiles differ by more than their noise floor', () => {
    const before = {
      measures: { refresh_ms: measureOf([16.6, 16.7, 16.8]), dropped: measureOf([2, 3, 4]) },
    };
    const near = {
      measures: { refresh_ms: measureOf([16.7, 16.7, 16.7]), dropped: measureOf([4, 5, 5]) },
    };
    assert.deepEqual(bracket(before, near), { stable: true, drifts: [] });
    const far = {
      measures: { refresh_ms: measureOf([8.3, 8.3, 8.4]), dropped: measureOf([3, 3, 3]) },
    };
    const result = bracket(before, far);
    assert.equal(result.stable, false);
    assert.deepEqual(result.drifts, [
      { measure: 'refresh_ms', before: 16.7, after: 8.3, noise_floor: 0.2 },
    ]);
    // One run has no spread, so any difference counts.
    assert.equal(
      bracket({ measures: { a: measureOf([1]) } }, { measures: { a: measureOf([1.1]) } }).stable,
      false,
    );
  });

  it('reads a metric within the camera’s resolution as below resolution', () => {
    const stall = measureFixture('stall');
    const resolution = { latency_ms: 40, stall_frames: 2, hitch_ms_per_s: 300, dropped_pct: 10 };
    const lines = stepMetricLines(stall, '', resolution, 1000 / 60).join('\n');
    assert.match(lines, /first change below resolution, settle 183 ms/);
    assert.match(
      lines,
      /longest stall below resolution, 2 frames missed, hitch below resolution, dropped 22.2% worst/,
    );
    assert.doesNotMatch(stepMetricLines(stall).join('\n'), /below resolution/);
  });
});

describe('terminal calibration', () => {
  /** An asciicast v2 of the script's output: `[seconds, text]` events. */
  const cast = (events: [number, string][]): string =>
    [
      JSON.stringify({ version: 2, width: 72, height: 12 }),
      ...events.map(([t, text]) => JSON.stringify([t, 'o', text])),
    ].join('\n');

  it('times the cast against the script, finds lost lines, and spreads bursts', () => {
    const events: [number, string][] = [[0.5, 'vidtk-cal rate=60 count=10 bursts=2x3 gap=250\r\n']];
    for (let seq = 0; seq < 10; seq++) {
      const written = Math.round(1000 + seq * (1000 / 60)) / 1;
      if (seq === 4) {
        continue; // lost
      }
      const late = seq === 7 ? 5 : 0;
      events.push([
        (written + 3 + late) / 1000,
        `c ${String(seq).padStart(4, '0')} ${written.toFixed(1)}\r\n`,
      ]);
    }
    for (const burst of [0, 1]) {
      const written = 1500 + burst * 250;
      const line = (n: number): string =>
        `b ${String(burst)} 0${String(n)} ${written.toFixed(1)}\r\n`;
      events.push([(written + 3) / 1000, line(0) + line(1)], [(written + 5) / 1000, line(2)]);
    }
    const run = profileTerminalRun(1, cast(events));
    assert.deepEqual(run.lines, { expected: 16, found: 15, delivered_pct: 93.8 });
    assert.equal(run.timestamp_error_ms.median, 0);
    assert.equal(run.timestamp_error_ms.max, 5);
    assert.deepEqual(run.bursts, { events_max: 2, spread_max_ms: 2 });
    const profile = terminalProfile([run], 'asciinema 3.2.1');
    assert.equal(profile.verdict.ok, false);
    assert.deepEqual(profile.verdict.reasons, [
      'run 1: the cast holds 15 of the 16 lines the script wrote',
    ]);
    assert.ok(TERMINAL_ERROR_FLOOR_MS > 5);
  });
});

describe('calibration scenario and fixture format', () => {
  it('films the same steps and targets as the example a person takes', () => {
    const example = parse(readFileSync(EXAMPLE, 'utf8')) as Record<string, unknown>;
    assert.deepEqual(example.steps, CALIBRATION_STEPS);
    assert.deepEqual(example.targets, CALIBRATION_TARGETS);
    assert.equal(example.hold, CALIBRATION_HOLD_S);
    assert.deepEqual(example.window, CALIBRATION_WINDOW);
  });

  it('reads back a PNG under every row filter', () => {
    const frame = readPng(
      readFileSync(join(TAKE, 'frames', ofKind(base.records, 'frame')[0]!.file)),
    );
    for (const filter of [0, 1, 2, 3, 4, undefined]) {
      const again = readPng(encodePng(frame, filter));
      assert.equal(again.width, frame.width);
      assert.deepEqual(again.data, frame.data);
    }
  });
});
