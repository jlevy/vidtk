/**
 * `vidtk calibrate`'s profile (src/measure/calibration.ts, src/measure/quality.ts,
 * src/calibrate/): measured on the committed fixtures (`tests/fixtures/calibration`, and
 * its `-shift` and `-flash` siblings: one real Chrome step each, the two-frame hitch, the
 * layout shift, and the flash, with their frames at the analysis size, read in-process with no ffmpeg), then with misses,
 * repeats, partial frames, re-timed frames, and hidden controls injected; frames the
 * decoder must refuse; the scores, grades, causes, comparison, and minimum built from
 * them; the terminal profile on a synthetic cast; and a calibration directory's runs
 * cleared and failed runs recorded.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { parse } from 'yaml';
import { clearCalibration } from '../src/calibrate/film.js';
import {
  profileCalibration,
  readProfile,
  readSnapshot,
  readTakeFrames,
} from '../src/calibrate/measure.js';
import {
  CALIBRATION_HOLD_S,
  CALIBRATION_STEPS,
  CALIBRATION_TARGETS,
  CALIBRATION_WINDOW,
} from '../src/calibrate/scenario.js';
import { profileTerminalRun, terminalProfile } from '../src/calibrate/terminal.js';
import { CLI_MAIN } from '../src/core/paths.js';
import { ofKind, readTrack, type TrackRecord } from '../src/core/track.js';
import { hexRgb, readFrame, type RgbImage, rowCells } from '../src/measure/barcode.js';
import {
  ANALYSIS_SCALE,
  controlScore,
  decodeFrame,
  pageHitchFrames,
  profileRun,
  type RunInput,
  type RunProfile,
  type Snapshot,
} from '../src/measure/calibration.js';
import {
  BUSY_LOAD_PER_CORE,
  combine,
  compareProfiles,
  GRADE_MIN,
  gradeOf,
  guiProfile,
  guiRunScores,
  parseMinQuality,
  WEIGHTS,
} from '../src/measure/quality.js';
import { stepMetricLines } from '../src/measure/report.js';
import { readPng } from '../src/measure/rgb.js';
import { encodePng } from '../scripts/calibration-fixture.js';
import { measureFixture } from '../scripts/measure-fixtures.js';

const FIXTURES = join(import.meta.dirname, 'fixtures');
const EXAMPLE = join(import.meta.dirname, '..', 'examples', 'calibrate', 'calibrate.yaml');

/** A fixture's one run, read. */
async function readFixture(name: string): Promise<RunInput> {
  const take = join(FIXTURES, name, 'run-1.take');
  const snapshot = readSnapshot(join(take, 'page-record.json'));
  const records = readTrack(join(take, 'track.jsonl'));
  const { decoded, sequence } = await readTakeFrames(take, records, snapshot);
  return { run: 1, snapshot, records, decoded, sequence, off: null };
}

let base: RunInput;
let baseline: RunProfile;
let shift: RunInput;
let flash: RunInput;

beforeAll(async () => {
  base = await readFixture('calibration');
  baseline = profileRun(base);
  shift = await readFixture('calibration-shift');
  flash = await readFixture('calibration-flash');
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

/** The page's rAF time of frame `id` on the take's clock, in ms. */
function pageAt(input: RunInput, id: number): number {
  const take = input.records.find((record) => record.kind === 'take') as unknown as {
    clock: { epoch_ms: number };
  };
  const { snapshot } = input;
  return (
    snapshot.time_origin_ms +
    snapshot.frames.t[id - snapshot.frames.first_id]! -
    take.clock.epoch_ms
  );
}

/** The places in the take of `count` consecutive frames well inside the fixture's hold. */
function inHold(input: RunInput, count: number): number[] {
  const hold = input.records.find(
    (record) => record.kind === 'text' && (record as { when?: unknown }).when === 'after-wait',
  )!;
  const first = input.decoded.findIndex((frame) => frame.t_ms >= hold.t * 1000 + 50);
  return Array.from({ length: count }, (_, i) => first + i);
}

describe('calibration profile on the fixture', () => {
  it('reads every frame and measures the camera at its rate', () => {
    assert.equal(baseline.fidelity.readable_pct, 100);
    assert.equal(baseline.delivery.delivered_pct, 100);
    assert.equal(baseline.holds.longest_miss, 0);
    assert.equal(baseline.delivery.repeated, 0);
    assert.ok(Math.abs(baseline.refresh.barcode_interval_ms! - 1000 / 60) < 0.5);
    // The screencast's frames came about 23 ms after the page drew them, give or take 4.
    assert.ok(baseline.timestamp_error_ms.median! > 15 && baseline.timestamp_error_ms.median! < 35);
    assert.equal(baseline.timing.within_half_frame, baseline.timing.frames);
    assert.equal(baseline.pacing.matched, baseline.pacing.pairs);
    assert.equal(baseline.floor.longest_stall_frames, 0);
  });

  it('sizes the two-frame hitch with its late frame and the one after it', () => {
    const [hitch] = baseline.controls;
    assert.equal(hitch?.cue, 'hitch2');
    assert.equal(hitch.camera_missed, 0);
    assert.equal(hitch.injected, 2);
    assert.equal(hitch.expected, 2);
    assert.equal(hitch.camera_measured, 2);
    // The page drew its frame 50 ms after the one before; the camera delivered it 58.8 ms
    // after, and the next 10.1 ms after that. Gap by gap the 58.8 ms read as 3 frames
    // missed; with the next gap, 68.9 ms for two frames, as 2.
    assert.equal(hitch.measured, 2);
    assert.equal(hitch.score, 1);
  });

  it('counts frames the camera missed in a hold as dropped, and their longest run', () => {
    const drop = inHold(base, 3);
    const profile = profileRun(without(base, new Set(drop)));
    const pageFrames = baseline.holds.page_frames;
    assert.equal(profile.holds.dropped, 3);
    assert.equal(profile.holds.longest_miss, 3);
    assert.equal(
      profile.holds.delivered_pct,
      Math.round((1000 * (pageFrames - 3)) / pageFrames) / 10,
    );
    assert.equal(profile.holds.page_frames, pageFrames);
    // The analysers would read those three as a three-frame stall of the camera's own.
    assert.equal(profile.floor.longest_stall_frames, 3);
    assert.ok(profile.pacing.matched === profile.pacing.pairs);
  });

  it('does not join misses in two holds into one stall', () => {
    // Two holds with a boundary between them; one frame missed at the end of the first
    // and one at the start of the second.
    const text = (step: number, when: string, t: number): TrackRecord => ({
      t,
      kind: 'text',
      step,
      when,
      title: '',
      text: '',
    });
    const ids = base.decoded.map((frame) => frame.id!);
    const at = (place: number): number => pageAt(base, ids[place]!) / 1000;
    const first = [at(4) - 0.001, at(9) + 0.001] as const;
    const second = [at(12) - 0.001, at(18) + 0.001] as const;
    const records = [
      ...base.records.filter((record) => record.kind !== 'text'),
      text(7, 'after-wait', first[0]),
      text(7, 'after-hold', first[1]),
      text(8, 'after-wait', second[0]),
      text(8, 'after-hold', second[1]),
    ];
    const split = { ...base, records };
    const profile = profileRun(without(split, new Set([9, 12])));
    assert.equal(profile.holds.dropped, 2);
    assert.equal(profile.holds.longest_miss, 1);
    assert.equal(profileRun(split).holds.dropped, 0);
  });

  it('counts a page frame filmed twice as a repeat, kept or pruned', () => {
    const [at] = inHold(base, 1);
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
    const [at] = inHold(base, 1);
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

  it('scores a frame delivered late in timing and pacing', () => {
    const [at] = inHold(base, 1);
    const late = (frame: { t_ms: number }, i: number): number =>
      i === at ? frame.t_ms + 12 : frame.t_ms;
    const profile = profileRun({
      ...base,
      decoded: base.decoded.map((frame, i) => ({ ...frame, t_ms: late(frame, i) })),
      sequence: {
        ...base.sequence!,
        frames: base.sequence!.frames.map((frame, i) => ({ ...frame, t_ms: late(frame, i) })),
      },
    });
    // 12 ms late is past half a frame (8.3 ms): the frame is timed in the wrong frame, and
    // the intervals either side of it round to 2 frames and 0. Read together, as one
    // presentation, they missed nothing: the floor counts no stall.
    assert.equal(profile.timing.within_half_frame, profile.timing.frames - 1);
    assert.equal(profile.pacing.matched, profile.pacing.pairs - 2);
    assert.equal(profile.floor.longest_stall_frames, 0);
  });
});

describe('the positive controls', () => {
  it('scores 0 a hitch whose frames the camera re-timed evenly', () => {
    // A camera that stamped every frame a refresh apart would hide the stall.
    const interval = baseline.refresh.barcode_interval_ms!;
    const t0 = base.decoded[0]!.t_ms;
    const even = <T extends { t_ms: number }>(frame: T, i: number): T => ({
      ...frame,
      t_ms: t0 + i * interval,
    });
    const profile = profileRun({
      ...base,
      decoded: base.decoded.map(even),
      sequence: { ...base.sequence!, frames: base.sequence!.frames.map(even) },
    });
    const [hitch] = profile.controls;
    assert.equal(hitch?.measured, null);
    assert.equal(hitch.score, 0);
    assert.match(hitch.note, /no stall/);
  });

  it('measures the layout shift at its distance, and scores 0 a shift it cannot see', () => {
    const measured = profileRun(shift).controls;
    assert.deepEqual(
      measured.map(({ cue, expected, measured: got, score }) => ({ cue, expected, got, score })),
      [{ cue: 'shift', expected: 48, got: 48, score: 1 }],
    );
    // Every frame the same as the first: no change in the shift row.
    const frozen = profileRun({
      ...shift,
      sequence: {
        ...shift.sequence!,
        frames: shift.sequence!.frames.map((frame) => ({
          ...frame,
          luma: shift.sequence!.frames[0]!.luma,
        })),
      },
    }).controls[0]!;
    assert.equal(frozen.measured, null);
    assert.equal(frozen.score, 0);
    assert.equal(frozen.note, 'no change in the shift row');
  });

  it('measures the one-frame flash, and scores 0 a flash the camera did not film', () => {
    const [measured] = profileRun(flash).controls;
    assert.equal(measured?.cue, 'flash');
    assert.equal(measured.measured, 1);
    assert.equal(measured.score, 1);
    const place = flash.decoded.findIndex((frame) => frame.id === measured.frame);
    assert.ok(place > 0);
    const [missed] = profileRun(without(flash, new Set([place]))).controls;
    assert.equal(missed?.camera_missed, 1);
    assert.equal(missed.score, 0);
    assert.equal(missed.note, 'the camera did not film the flash frame');
  });

  it('scores 0 every control the constants name that the page never injected', () => {
    const snapshot = structuredClone(base.snapshot);
    snapshot.constants.cues = {
      ...snapshot.constants.cues,
      flash: { kind: 'flash' },
      fade: { kind: 'transition' },
    };
    const controls = profileRun({ ...base, snapshot }).controls;
    assert.deepEqual(
      controls.map(({ cue, score, frame }) => ({ cue, score, frame })),
      [
        { cue: 'hitch2', score: 1, frame: 800 },
        { cue: 'flash', score: 0, frame: null },
      ],
    );
    assert.match(controls[1]!.note, /never injected/);
  });

  it('scores a measured size by how near it is, a hitch by its display gap', () => {
    assert.equal(controlScore('hitch', 1, 1), 1);
    assert.equal(controlScore('hitch', 1, 2), 2 / 3);
    assert.equal(controlScore('hitch', 4, 3), 4 / 5);
    assert.equal(controlScore('hitch', 2, null), 0);
    assert.equal(controlScore('shift', 48, 44), 44 / 48);
    assert.equal(controlScore('shift', 48, -48), 0);
    assert.equal(controlScore('flash', 1, 2), 0.5);
  });
});

describe('the decoder against the page’s log', () => {
  /** A frame the page could have drawn: its barcode rows, colour bar, and idle marker. */
  function drawn(snapshot: Snapshot, id: number, parts: { time?: number; bar?: number } = {}) {
    const C = snapshot.constants;
    const S = ANALYSIS_SCALE;
    const { w: W, h: H } = snapshot.geometry.viewport;
    const image: RgbImage = {
      width: Math.round(W * S),
      height: Math.round(H * S),
      data: new Uint8Array(Math.round(W * S) * Math.round(H * S) * 3),
    };
    const fill = (x: number, y: number, w: number, h: number, rgb: readonly number[]): void => {
      for (let r = Math.round(y * S); r < Math.round((y + h) * S); r++) {
        for (let c = Math.round(x * S); c < Math.round((x + w) * S); c++) {
          image.data.set(rgb, (r * image.width + c) * 3);
        }
      }
    };
    const t = snapshot.frames.t[(parts.time ?? id) - snapshot.frames.first_id]!;
    const rows = C.barcode.rows;
    for (const [row, value] of [
      [rows.frame, id],
      [rows.time, Math.round(t / rows.time.unitMs)],
    ] as const) {
      rowCells(value, row.bits, C.barcode).forEach((bit, i) => {
        fill(
          C.barcode.x + i * C.barcode.cell,
          row.y,
          C.barcode.cell,
          C.barcode.cell,
          bit ? [255, 255, 255] : [0, 0, 0],
        );
      });
    }
    fill(0, 0, C.bar.w, H, hexRgb(C.bar.colours[(parts.bar ?? id) % C.bar.colours.length]!));
    fill(C.marker.x, C.marker.y, C.marker.w, C.marker.h, hexRgb(C.marker.idle));
    return image;
  }

  /** Frame `a` above CSS row `y`, frame `b` below: a tear. */
  function torn(snapshot: Snapshot, a: number, b: number, y: number): RgbImage {
    const top = drawn(snapshot, a);
    const bottom = drawn(snapshot, b);
    const at = Math.round(y * ANALYSIS_SCALE) * top.width * 3;
    top.data.set(bottom.data.subarray(at), at);
    return top;
  }

  const decode = (snapshot: Snapshot, image: RgbImage) =>
    decodeFrame(
      readFrame(image, ANALYSIS_SCALE, snapshot.constants, snapshot.geometry.viewport.h),
      { t_ms: 0, index: 0 },
      snapshot,
    );

  it('reads a whole frame, and refuses one whose time row or colour is another frame’s', () => {
    const snapshot = base.snapshot;
    const id = snapshot.frames.first_id + 10;
    const whole = decode(snapshot, drawn(snapshot, id));
    assert.equal(whole.id, id);
    assert.equal(whole.unreadable, null);
    assert.equal(
      decode(snapshot, drawn(snapshot, id, { time: id + 1 })).unreadable,
      'time row: not the logged time',
    );
    assert.equal(
      decode(snapshot, drawn(snapshot, id, { bar: id + 1 })).unreadable,
      "colour bar: not the frame's colour",
    );
  });

  it('refuses a frame torn between its barcode rows, and reads no torn frame as a third id', () => {
    const snapshot = base.snapshot;
    const a = snapshot.frames.first_id + 10;
    // Frame row of one frame, time row and colour bar of the next (the review's probe).
    const between = decode(snapshot, torn(snapshot, a, a + 1, 28));
    assert.equal(between.id, a);
    assert.match(between.unreadable ?? '', /^time row/);
    // A tear at every analysis row: unreadable from inside the frame row's read cells
    // (y 12 to 20 of its 8 to 24) to the last bar patch (BAR_PATCHES), and never a frame
    // other than the two. A tear above reads as the frame below it; one lower than the
    // last patch, as the frame above it.
    const read: number[] = [];
    for (let y = 0; y < snapshot.geometry.viewport.h; y += 4) {
      const frame = decode(snapshot, torn(snapshot, a, a + 1, y));
      assert.ok(frame.id === null || frame.id === a || frame.id === a + 1, `tear at ${String(y)}`);
      if (frame.unreadable === null) {
        read.push(y);
      }
    }
    assert.deepEqual(
      read.filter((y) => y > 12 && y < 772),
      [],
    );
    assert.ok(read.length > 0);
  });
});

describe('quality: scores, grades, causes', () => {
  const about = {
    backend: 'chrome',
    camera: 'screencast-jpeg-q90',
    window: { ...CALIBRATION_WINDOW, scale: 2 },
    engine: null,
    failed: [],
  };

  it('grades a score at each band’s least score and just under it', () => {
    for (const [score, grade] of [
      [100, 'excellent'],
      [GRADE_MIN.excellent, 'excellent'],
      [GRADE_MIN.excellent - 0.1, 'good'],
      [GRADE_MIN.good, 'good'],
      [GRADE_MIN.good - 0.1, 'fair'],
      [GRADE_MIN.fair, 'fair'],
      [GRADE_MIN.fair - 0.1, 'poor'],
      [0, 'poor'],
    ] as const) {
      assert.equal(gradeOf(score), grade, String(score));
    }
    assert.equal(
      Object.values(WEIGHTS).reduce((sum, weight) => sum + weight, 0),
      100,
    );
  });

  it('scores each dimension as the share the capture got right', () => {
    const run = structuredClone(baseline);
    run.delivery.captured = run.delivery.page_frames - 3;
    run.timing.within_half_frame = run.timing.frames - 4;
    const scores = guiRunScores(run);
    assert.equal(scores.delivery, (run.delivery.page_frames - 3) / run.delivery.page_frames);
    assert.equal(scores.timing, (run.timing.frames - 4) / run.timing.frames);
    assert.equal(scores.controls, 1);
    assert.equal(scores.fidelity, 1);
    assert.equal(scores.overhead, null);
  });

  it('weighs the dimensions a profile has, and scores stability from the runs', () => {
    const one = combine([{ delivery: 1, controls: 0.5 }], {}, 1);
    // delivery 25 and controls 25 share the weight: (100 + 50) / 2.
    assert.equal(one.score, 75);
    assert.equal(one.dimensions.stability, undefined);
    const two = combine([{ delivery: 1 }, { delivery: 0.9 }], {}, 2);
    assert.equal(two.dimensions.delivery?.score, 90);
    assert.equal(two.dimensions.delivery.spread, 10);
    assert.equal(two.dimensions.stability?.score, 90);
    // A run attempted but not measured costs stability its share.
    const failed = combine([{ delivery: 1 }], {}, 2);
    assert.equal(failed.dimensions.stability?.score, 50);
  });

  it('names causes from the evidence: load, where frames were missed, order, a miscount', () => {
    const run = structuredClone(baseline);
    const hitch = run.controls.findIndex((control) => control.kind === 'hitch');
    run.controls[hitch] = {
      ...run.controls[hitch]!,
      expected: 2,
      measured: 3,
      camera_measured: 2,
      score: 0.75,
    };
    run.load = { platform: 'darwin arm64', cpus: 10, loadavg: [12, 10, 9] };
    run.holds.delivered_pct = 99;
    run.boundaries.delivered_pct = 80;
    run.delivery.captured = Math.round(run.delivery.page_frames * 0.9);
    run.out_of_order.arrival = 2;
    run.pacing.matched = Math.round(run.pacing.pairs * 0.8);
    const profile = guiProfile([run], about);
    const text = profile.causes.map(
      (cause) => `${cause.dimension}: ${cause.cause} => ${cause.remedy}`,
    );
    assert.ok(12 / 10 >= BUSY_LOAD_PER_CORE);
    assert.ok(
      text.includes(
        'delivery: the machine was busy: load 12.0 on 10 cores => calibrate with less else running',
      ),
      text.join('\n'),
    );
    assert.ok(
      text.some((line) =>
        line.startsWith(
          'delivery: the camera missed more frames while the driver sent input (80.0% delivered) than while it waited (99.0%)',
        ),
      ),
    );
    assert.ok(text.some((line) => line.startsWith('pacing: 2 frames arrived out of order')));
    assert.ok(
      text.some((line) =>
        line.endsWith(
          "the analysers counted a 2-frame hitch as 3, though the camera's frames show it at its size => read a stall’s size as up to a frame off",
        ),
      ),
      text.join('\n'),
    );
    assert.ok(text.some((line) => line.startsWith('stability: one run has no noise floor')));
    // An idle machine that missed frames while the page was left alone points elsewhere.
    const idle = structuredClone(run);
    idle.load = { platform: 'darwin arm64', cpus: 10, loadavg: [1, 1, 1] };
    idle.boundaries.delivered_pct = 99;
    idle.holds.delivered_pct = 90;
    const causes = guiProfile([idle], about).causes.filter(
      (cause) => cause.dimension === 'delivery',
    );
    assert.deepEqual(
      causes.map((cause) => cause.cause),
      ['the camera missed frames even while the page was left alone (90.0% delivered)'],
    );
  });

  it('names a hitch the analysers took as a pause, and a failed run', () => {
    const run = structuredClone(baseline);
    run.controls[0] = {
      ...run.controls[0]!,
      measured: null,
      score: 0,
      note: "no stall: the display did not change for 105 ms, longer than the analysers' still window of 100 ms, and they took it as a pause",
    };
    const profile = guiProfile([run], {
      ...about,
      failed: [{ run: 2, reasons: ['camera: stopped'] }],
    });
    const text = profile.causes.map((cause) => cause.cause);
    assert.ok(
      text.includes(
        `${run.controls[0].cue} (run 1): measured nothing of 2: no stall: the display did not change for 105 ms, longer than the analysers' still window of 100 ms, and they took it as a pause`,
      ),
      text.join('\n'),
    );
    assert.ok(text.includes('run 2 could not be measured: camera: stopped'));
    assert.equal(profile.repeats, 2);
    assert.equal(profile.quality.dimensions.stability?.score, 50);
  });

  it('scores a hitch against the frames the page drew, when a busy machine stretched it', () => {
    // CI's Ubuntu runner on 2026-12-03 drew a 1-frame hitch as 50.1 ms between its frames,
    // 2 missed by its own clock. The fixture's page saw 50 ms across its hitch, so the same
    // record injecting 1 frame is that case.
    const snapshot = structuredClone(base.snapshot);
    const defect = snapshot.defects.find((each) => each.kind === 'hitch')!;
    assert.equal(pageHitchFrames(defect), 2);
    defect.frames = 1;
    const run = profileRun({ ...base, snapshot });
    const { injected, expected, measured, camera_measured, score, note } = run.controls[0]!;
    assert.deepEqual(
      { injected, expected, measured, camera_measured, score },
      { injected: 1, expected: 2, measured: 2, camera_measured: 2, score: 1 },
    );
    // Against the injected size the machine's stretch would have cost the camera a third.
    assert.equal(controlScore('hitch', 1, 2), 2 / 3);
    assert.match(note, /; the page's own block ran 2 frames, not the 1 injected$/);
    run.load = { platform: 'linux x64', cpus: 4, loadavg: [6, 5, 4] };
    const causes = guiProfile([run], about).causes.map((cause) => cause.cause);
    assert.ok(
      causes.includes(
        "hitch2 (run 1): the page's own block ran 2 frames, not the 1 injected: the machine was busy (load 6.0 on 4 cores); scored against what the page drew, not against the camera",
      ),
      causes.join('\n'),
    );
    // A page that kept to the injected size is not named.
    assert.ok(
      !guiProfile([baseline], about).causes.some((cause) => cause.cause.includes('own block')),
    );
  });

  it('reads a hitch around which the camera missed a frame, and says the size includes it', () => {
    // CI's macOS runner on 2026-12-03 missed a frame at a 2-frame hitch: the analysers still
    // read a stall of 3 from the frames around it, and the camera's own count could not be
    // made. Missing the blocked frame is that case; missing the one after reads a frame long.
    const place = base.decoded.findIndex((frame) => frame.id === baseline.controls[0]!.frame);
    const pick = (run: RunProfile) => {
      const { camera_missed, expected, measured, camera_measured, score } = run.controls[0]!;
      return { camera_missed, expected, measured, camera_measured, score };
    };
    assert.deepEqual(pick(profileRun(without(base, new Set([place])))), {
      camera_missed: 1,
      expected: 2,
      measured: 3,
      camera_measured: null,
      score: 0.75,
    });
    const after = profileRun(without(base, new Set([place + 1])));
    assert.deepEqual(pick(after), {
      camera_missed: 1,
      expected: 2,
      measured: 4,
      camera_measured: null,
      score: 0.6,
    });
    const causes = guiProfile([after], about).causes.map((cause) => cause.cause);
    assert.ok(
      causes.includes(
        'hitch2 (run 1): measured 4 frames of 2, with 1 of the page frames around it not filmed, which the size read includes',
      ),
      causes.join('\n'),
    );
  });

  it('says what a profile can be trusted for in one line', () => {
    const profile = guiProfile([baseline, baseline], about);
    assert.match(
      profile.summary,
      /^Excellent \(100\): trust stalls of 1\+ frames; latency to ±\d+ ms\.$/,
    );
  });

  it('compares two profiles’ scores against their noise: steady, drifted, changed', () => {
    const quality = (score: number, spread: number) => ({
      score,
      spread,
      dimensions: { delivery: { score, spread } },
    });
    const at = (a: number, b: number) =>
      compareProfiles({ quality: quality(a, 2) } as never, { quality: quality(b, 1) } as never)
        .drift;
    assert.equal(at(90, 92), 'steady');
    assert.equal(at(90, 93), 'drifted');
    assert.equal(at(90, 94.5), 'changed');
    const single = compareProfiles(
      { quality: quality(90, 0) } as never,
      { quality: quality(90.8, 0) } as never,
    );
    assert.equal(single.changes[0]?.noise_floor, 1);
    assert.equal(single.drift, 'steady');
    // Stability is the spread that sets each floor, so it is not itself compared.
    const steadier = (stability: number) => ({
      score: 90,
      spread: 2,
      dimensions: {
        delivery: { score: 90, spread: 2 },
        stability: { score: stability, spread: null },
      },
    });
    const spreads = compareProfiles(
      { quality: steadier(94) } as never,
      { quality: steadier(99) } as never,
    );
    assert.equal(spreads.drift, 'steady');
    assert.deepEqual(
      spreads.changes.map((change) => change.name),
      ['overall', 'delivery'],
    );
  });

  it('reads a minimum quality as a score, a grade, or a dimension’s', () => {
    assert.deepEqual(parseMinQuality('80'), { dimension: 'overall', score: 80 });
    assert.deepEqual(parseMinQuality('good'), { dimension: 'overall', score: GRADE_MIN.good });
    assert.deepEqual(parseMinQuality('delivery=fair'), {
      dimension: 'delivery',
      score: GRADE_MIN.fair,
    });
    assert.equal(parseMinQuality('great'), null);
    assert.equal(parseMinQuality('speed=90'), null);
    assert.equal(parseMinQuality('101'), null);
  });
});

describe('reading a step against a camera’s resolution', () => {
  const stall = measureFixture('stall');
  const resolution = (stallFrames: number, missed: number) => ({
    latency_ms: 40,
    stall_frames: stallFrames,
    missed_in_window: [4, 8, 16, 32].map((slots) => ({ slots, missed })),
    dropped_pct: 10,
    hitch_ms_per_s: 300,
  });

  it('reads a step’s pacing as below resolution only when the camera alone could make it', () => {
    const pacing = stall.pacing!;
    assert.ok(pacing.missed_frames === 2 && pacing.motion_ms < 1000);
    const below = stepMetricLines(stall, '', resolution(2, 2)).join('\n');
    assert.match(below, /first change below resolution, settle 183 ms/);
    assert.match(
      below,
      /^pacing: \d+ changes over \d+ ms, 2 frames missed: below resolution, the camera alone made 2 look missed in \d+$/m,
    );
    // A camera that never stalled for two frames in a row cannot make this stall.
    const above = stepMetricLines(stall, '', resolution(1, 4)).join('\n');
    assert.doesNotMatch(above, /below resolution, the camera/);
    // Rates over less than a second of motion are not compared with the camera's.
    assert.match(above, /hitch \d+ ms\/s, dropped [\d.]+% worst, [\d.]+% p95$/m);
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

  it('times the cast against the script, finds lost lines, and scores them', () => {
    const events: [number, string][] = [[0.5, 'vidtk-cal rate=60 count=10 bursts=2x3 gap=250\r\n']];
    for (let seq = 0; seq < 10; seq++) {
      const written = Math.round(1000 + seq * (1000 / 60)) / 1;
      if (seq === 4) {
        continue; // lost
      }
      const late = seq === 7 ? 12 : 0;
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
    assert.equal(run.timestamp_error_ms.max, 12);
    // Line 7, 12 ms late, is past half a frame at 60 fps; the intervals either side miss.
    assert.deepEqual(run.timing, { lines: 9, within_half_frame: 8 });
    assert.equal(run.pacing.pairs - run.pacing.matched, 2);
    assert.deepEqual(run.bursts, { events_max: 2, spread_max_ms: 2 });
    const profile = terminalProfile([run], 'asciinema 3.2.1');
    assert.equal(profile.quality.dimensions.delivery?.score, 93.8);
    assert.equal(profile.quality.dimensions.delivery.grade, 'fair');
    assert.deepEqual(
      profile.causes.map((cause) => cause.dimension),
      ['delivery', 'timing', 'stability'],
    );
  });
});

describe('a calibration directory', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'vidtk-calibrate-test-'));
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });

  it('clears an earlier calibration’s runs and profile, and nothing else', () => {
    const dir = join(scratch, 'clear');
    mkdirSync(dir);
    cpSync(join(FIXTURES, 'calibration', 'run-1.take'), join(dir, 'run-3-off.take'), {
      recursive: true,
    });
    writeFileSync(
      join(dir, 'run-3-off.take', 'receipt.json'),
      JSON.stringify({ kind: 'vidtk.gui-take' }),
    );
    mkdirSync(join(dir, 'run-4.take'));
    writeFileSync(join(dir, 'calibration.json'), '{}');
    writeFileSync(join(dir, 'notes.txt'), 'kept');
    clearCalibration(dir);
    assert.ok(!existsSync(join(dir, 'run-3-off.take')));
    assert.ok(!existsSync(join(dir, 'calibration.json')));
    // Not a take: left for the take to refuse.
    assert.ok(existsSync(join(dir, 'run-4.take')));
    assert.ok(existsSync(join(dir, 'notes.txt')));
  });

  it('records a run it cannot measure as failed, and fails only when none can be', async () => {
    const dir = join(scratch, 'failed');
    mkdirSync(dir);
    cpSync(join(FIXTURES, 'calibration', 'run-1.take'), join(dir, 'run-1.take'), {
      recursive: true,
    });
    cpSync(join(dir, 'run-1.take'), join(dir, 'run-2.take'), { recursive: true });
    rmSync(join(dir, 'run-2.take', 'page-record.json'));
    const profile = await profileCalibration(
      dir,
      [1, 2, 3],
      () => undefined,
      new Map([[3, ['Chrome would not start']]]),
    );
    assert.equal(profile.runs.length, 1);
    assert.deepEqual(profile.failed_runs, [
      { run: 2, reasons: ['its take has no record of what the page drew'] },
      { run: 3, reasons: ['Chrome would not start', 'it has no take'] },
    ]);
    assert.equal(profile.repeats, 3);
    rmSync(join(dir, 'run-1.take', 'page-record.json'));
    await assert.rejects(profileCalibration(dir, [1, 2]), /no run in .* could be measured/);
  });

  it('reads back only a profile of this version', () => {
    const file = join(scratch, 'old.json');
    writeFileSync(file, JSON.stringify({ kind: 'vidtk.calibration', calibration_version: 1 }));
    assert.throws(() => readProfile(file), /not a calibration profile of version 2/);
  });

  it('refuses to audit a take against another camera’s profile', () => {
    const take = join(scratch, 'audit.take');
    cpSync(join(FIXTURES, 'calibration', 'run-1.take'), take, { recursive: true });
    const receipt = JSON.parse(readFileSync(join(take, 'receipt.json'), 'utf8')) as Record<
      string,
      unknown
    >;
    writeFileSync(
      join(take, 'receipt.json'),
      JSON.stringify({ ...receipt, kind: 'vidtk.gui-take', settings: {} }),
    );
    // A hitch counted a frame long, so the profile has a weak dimension to name.
    const run = structuredClone(baseline);
    run.controls[0] = { ...run.controls[0]!, measured: 3, score: 0.75 };
    const profile = guiProfile([run], {
      backend: 'chrome',
      camera: 'screencast-jpeg-q90',
      window: null,
      engine: null,
      failed: [],
    });
    const audit = (camera: string) => {
      const file = join(scratch, `${camera}.json`);
      writeFileSync(file, JSON.stringify({ ...profile, camera }));
      return spawnSync(process.execPath, [CLI_MAIN, 'audit', take, '--calibration', file], {
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1', PATH: '' },
      });
    };
    const other = audit('window-png');
    assert.equal(other.status, 2);
    assert.match(
      other.stderr,
      /profiles the chrome backend's window-png camera, not this take's chrome screencast-jpeg-q90/,
    );
    const same = audit('screencast-jpeg-q90');
    assert.equal(same.status, 0, same.stderr);
    assert.match(
      same.stdout,
      /^calibration: screencast-jpeg-q90 \d+ of 100 \(\w+\); weak: controls 75 poor$/m,
    );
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
    const take = join(FIXTURES, 'calibration', 'run-1.take');
    const frame = readPng(
      readFileSync(join(take, 'frames', ofKind(base.records, 'frame')[0]!.file)),
    );
    for (const filter of [0, 1, 2, 3, 4, undefined]) {
      const again = readPng(encodePng(frame, filter));
      assert.equal(again.width, frame.width);
      assert.deepEqual(again.data, frame.data);
    }
  });
});
