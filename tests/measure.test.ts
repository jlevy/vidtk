/**
 * The frame analysers (src/measure/): each defect's synthetic fixture
 * (`scripts/measure-fixtures.ts`) must trip its analyser and the clean control must trip
 * none; a gap while the page is still must not read as a stall; the track places each
 * step as the page helper does; and, where ffmpeg is installed, the real fixture take
 * decodes and measures to its pinned numbers.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  FIXTURES,
  FLASH_BOX,
  FRAME_MS,
  INPUT_MS,
  measureFixture,
} from '../scripts/measure-fixtures.js';
import { CLI_MAIN, PACKAGE_ROOT } from '../src/core/paths.js';
import { whichProgram } from '../src/core/tools.js';
import { readTrack } from '../src/core/track.js';
import {
  analyseFrames,
  CHANGE_DELTA,
  CHANGE_MIN_CELLS,
  type FrameSequence,
  type LumaFrame,
  type StepWindow,
} from '../src/measure/analyse.js';
import { analysisGrid, CELL_CSS_PX, MAX_DECODED_BYTES } from '../src/measure/decode.js';
import { type Metrics, measureTake, METRICS_VERSION, stepWindows } from '../src/measure/take.js';

const FIXTURE_TAKE = join(PACKAGE_ROOT, 'tests/fixtures/same-frames-gui/take');

/** A step whose input is at 1000 ms and that ends at 1800 ms, measured over the whole frame. */
const step = (overrides: Partial<StepWindow> = {}): StepWindow => ({
  step: 0,
  label: 'step',
  anchor: 'input',
  anchor_ms: 1000,
  end_ms: 1800,
  page_still_at_ms: null,
  page: null,
  region: null,
  ...overrides,
});

const near = (actual: number | null | undefined, expected: number): void => {
  expect(actual).not.toBeNull();
  expect(actual).toBeCloseTo(expected, 0);
};

describe('the analysers on synthetic frames', () => {
  it('trip nothing on the clean control', () => {
    const clean = measureFixture('clean');
    near(clean.first_change_ms, 2 * FRAME_MS);
    near(clean.settle_ms, 2 * FRAME_MS + 9 * FRAME_MS);
    assert.equal(clean.settled, true);
    assert.equal(clean.changes, 10);
    assert.deepEqual(
      {
        missed: clean.pacing?.missed_frames,
        stall: clean.pacing?.longest_stall_ms,
        hitch: clean.pacing?.hitch_ms_per_s,
        dropped: clean.pacing?.dropped_pct,
      },
      { missed: 0, stall: 0, hitch: 0, dropped: { worst: 0, p95: 0 } },
    );
    assert.deepEqual(clean.flashes, []);
    assert.deepEqual(clean.blanks, []);
    assert.equal(clean.later_changes, 0);
  });

  it('find a two-frame stall in motion as missed frames, a stall, and hitch time', () => {
    const stall = measureFixture('stall');
    assert.equal(stall.pacing?.missed_frames, 2);
    near(stall.pacing.longest_stall_ms, 3 * FRAME_MS);
    // 2 frames missed in 150 ms of motion; 2 of the 9 expected frames dropped.
    near(stall.pacing.hitch_ms_per_s, (2 * FRAME_MS) / 0.15);
    assert.deepEqual(stall.pacing.dropped_pct, { worst: 22.2, p95: 22.2 });
    assert.deepEqual(stall.flashes, [], 'a bar that jumps past a tile is no flash');
  });

  it('find a one-frame flash where it was drawn, beside the motion', () => {
    const { flashes } = measureFixture('flash');
    assert.equal(flashes.length, 1);
    near(flashes[0]?.at_ms, 2 * FRAME_MS + 4 * FRAME_MS);
    near(flashes[0]?.shown_ms, FRAME_MS);
    assert.equal(flashes[0]?.frames, 1);
    assert.deepEqual(flashes[0].box, FLASH_BOX);
  });

  it('find a blank frame mid-transition, and report it once, as blank', () => {
    const blank = measureFixture('blank');
    assert.equal(blank.blanks.length, 1);
    near(blank.blanks[0]?.at_ms, 2 * FRAME_MS + 5 * FRAME_MS);
    assert.equal(blank.blanks[0]?.frames, 1);
    assert.deepEqual(blank.flashes, []);
  });

  it('read a delayed first change as latency, and a long slide as a late settle', () => {
    near(measureFixture('latency').first_change_ms, 150);
    near(measureFixture('slow-settle').settle_ms, 2 * FRAME_MS + 35 * FRAME_MS);
    assert.equal(measureFixture('slow-settle').pacing?.missed_frames, 0);
  });

  it('do not count a gap while the page is still as a stall', () => {
    const gap = measureFixture('still-gap');
    assert.equal(gap.pacing?.runs, 2);
    assert.equal(gap.pacing.missed_frames, 0);
    assert.equal(gap.pacing.longest_stall_ms, 0);
    assert.equal(gap.repeats, 24, 'the pruned repeats are counted, as repeats');
    near(gap.settle_ms, 2 * FRAME_MS + 4 * FRAME_MS + 400 + 4 * FRAME_MS);
  });

  it('end the transition at the gap when the page did not say it was still', () => {
    const { sequence, window } = FIXTURES['still-gap'];
    const [gap] = analyseFrames(sequence, [{ ...window, page_still_at_ms: null }]).steps;
    near(gap?.settle_ms, 2 * FRAME_MS + 4 * FRAME_MS);
    assert.equal(gap?.later_changes, 5);
    assert.equal(gap.pacing?.missed_frames, 0);
  });

  it('end the transition where the page said it was still', () => {
    const { sequence, window } = FIXTURES.clean;
    const [early] = analyseFrames(sequence, [{ ...window, page_still_at_ms: INPUT_MS + 90 }]).steps;
    near(early?.settle_ms, 2 * FRAME_MS + 3 * FRAME_MS);
    assert.equal(early?.later_changes, 6);
    assert.equal(early.settled, false, 'the next change came within the still window');
  });

  it('look only inside a step’s region', () => {
    const { sequence, window } = FIXTURES.flash;
    // Around the box, with text in it: a region the box filled would see a blank frame.
    const region = { x: 40, y: 28, w: 24, h: 12 };
    const [boxed] = analyseFrames(sequence, [{ ...window, region }]).steps;
    near(boxed?.first_change_ms, 2 * FRAME_MS + 4 * FRAME_MS);
    assert.equal(boxed?.changes, 2, 'the box appearing and going; the bar is outside');
    assert.equal(boxed.flashes.length, 1);
  });
});

describe('change detection', () => {
  const grid = { width: 8, height: 8, cell_css: 1 };
  const frame = (t_ms: number, fill: (cell: number) => number): LumaFrame => ({
    t_ms,
    index: null,
    luma: Uint8Array.from({ length: 64 }, (_, cell) => fill(cell)),
  });
  const firstChange = (frames: LumaFrame[]): number | null =>
    analyseFrames({ ...grid, frames }, [step()]).steps[0]!.first_change_ms;

  it('passes over noise at the threshold and a change in fewer cells than the minimum', () => {
    const base = frame(900, () => 128);
    assert.equal(firstChange([base, frame(1010, () => 128 + CHANGE_DELTA)]), null);
    const stray = (cells: number) =>
      frame(1010, (cell) => (cell < cells ? 128 + CHANGE_DELTA + 1 : 128));
    assert.equal(firstChange([base, stray(CHANGE_MIN_CELLS - 1)]), null);
    assert.equal(firstChange([base, stray(CHANGE_MIN_CELLS)]), 10);
  });

  it('measures the timeline over the whole frame, with pruned repeats', () => {
    const frames: LumaFrame[] = [
      { ...frame(0, () => 0), index: 0 },
      { ...frame(10, (cell) => (cell === 9 || cell === 18 ? 200 : 0)), index: 5 },
    ];
    const { timeline } = analyseFrames({ ...grid, frames }, []);
    assert.deepEqual(timeline, [
      { t_ms: 0, index: 0, repeats: 0, changed: null, box: null },
      { t_ms: 10, index: 5, repeats: 4, changed: 0.0313, box: { x: 1, y: 1, w: 2, h: 2 } },
    ]);
  });

  it('refuses frames out of order or of another size', () => {
    assert.throws(
      () => analyseFrames({ ...grid, frames: [frame(10, () => 0), frame(5, () => 0)] }, []),
      /earlier than the frame before/,
    );
    assert.throws(
      () =>
        analyseFrames({ ...grid, frames: [{ t_ms: 0, index: null, luma: new Uint8Array(3) }] }, []),
      /has 3 cells, not 64/,
    );
  });

  it('counts dropped frames over the worst second and the 95th percentile of seconds', () => {
    // 30 s of motion at 60 Hz with one 2-frame drop: the worst second dropped 2 of its
    // 60 frames, and fewer than 5% of the seconds hold the drop.
    const frames: LumaFrame[] = [];
    for (let n = 0; n <= 30 * 60; n++) {
      if (n !== 600 && n !== 601) {
        frames.push(frame(1000 + n * FRAME_MS, () => (n % 2 === 0 ? 50 : 200)));
      }
    }
    const sequence: FrameSequence = { ...grid, frames };
    const [motion] = analyseFrames(sequence, [step({ anchor_ms: 990, end_ms: 40_000 })]).steps;
    assert.equal(motion?.pacing?.missed_frames, 2);
    assert.deepEqual(motion.pacing.dropped_pct, { worst: 3.3, p95: 0 });
  });
});

describe('the analysis grid', () => {
  it('makes a cell of CELL_CSS_PX CSS pixels at any device scale', () => {
    const cell = CELL_CSS_PX;
    assert.deepEqual(analysisGrid({ width: 800, height: 500 }, 1, 18), {
      width: 800 / cell,
      height: 500 / cell,
      cell_css: cell,
    });
    assert.deepEqual(analysisGrid({ width: 1600, height: 1000 }, 2, 18), {
      width: 800 / cell,
      height: 500 / cell,
      cell_css: cell,
    });
  });

  it('doubles the cell until the decoded frames fit the memory bound', () => {
    const frames = Math.floor(MAX_DECODED_BYTES / (200 * 125)) + 1;
    const grid = analysisGrid({ width: 800, height: 500 }, 1, frames);
    assert.equal(grid.cell_css, 2 * CELL_CSS_PX);
    assert.ok(frames * grid.width * grid.height <= MAX_DECODED_BYTES);
  });
});

describe('stepWindows on the fixture take’s track', () => {
  const windows = stepWindows(readTrack(join(FIXTURE_TAKE, 'track.jsonl')));

  it('anchors each step on its first input that is not a pointer move', () => {
    assert.deepEqual(
      windows.map((w) => [w.label, w.anchor, Math.round(w.anchor_ms * 10) / 10]),
      [
        ['hover nav(Notes)', 'pointer', 322.7],
        ['click nav(Notes)', 'input', 1895.8],
        ['wait', 'begin', 2681.4],
        ['click search', 'input', 3981.1],
        ['type ab', 'input', 4712.9],
        ['key Escape', 'input', 5414.7],
      ],
    );
  });

  it('moves the page’s own times onto the step’s anchor', () => {
    // The page counted typing from its last key, 27.6 ms after the first.
    const typed = windows[4]!;
    assert.deepEqual(typed.page, { first_change_ms: 29.8, ready_ms: 46.7, still_ms: 97.3 });
    // A hover has no press for the page to count from.
    assert.equal(windows[0]!.page, null);
    near(windows[1]!.page_still_at_ms, 1992.97);
    assert.equal(windows[2]!.page_still_at_ms, null, 'a step with no wait');
  });
});

describe('vidtk audit without ffmpeg', () => {
  it('lists the rest of the take and says its frames were not measured', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'vidtk-measure-test-'));
    try {
      const take = join(scratch, 'fixture.take');
      cpSync(FIXTURE_TAKE, take, { recursive: true });
      const audit = spawnSync(process.execPath, [CLI_MAIN, 'audit', take], {
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1', PATH: '' },
      });
      assert.equal(audit.status, 0, audit.stderr);
      assert.match(audit.stdout, /^frames: not measured, since ffmpeg is not on PATH$/m);
      assert.match(audit.stdout, /^ 6 key Escape/m);
      assert.ok(!existsSync(join(take, 'metrics.json')));
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });
});

const ffmpeg = whichProgram('ffmpeg');

describe.skipIf(ffmpeg === undefined)('the fixture take, decoded (ffmpeg)', () => {
  const scratch = mkdtempSync(join(tmpdir(), 'vidtk-measure-test-'));
  afterAll(() => {
    rmSync(scratch, { recursive: true, force: true });
  });
  const before = readdirSync(FIXTURE_TAKE).sort();
  // Decoded in beforeAll, not here: vitest runs a skipped describe's body to collect its
  // tests, so decoding at collection would need ffmpeg on a runner that skips the block.
  let metrics: Metrics | null = null;
  beforeAll(() => {
    metrics = measureTake(FIXTURE_TAKE, readTrack(join(FIXTURE_TAKE, 'track.jsonl')));
  });

  it('decodes every kept frame to the grid and writes nothing beside the take', () => {
    assert.ok(metrics !== null);
    assert.equal(metrics.metrics_version, METRICS_VERSION);
    assert.equal(metrics.frames, 18);
    assert.deepEqual(metrics.grid, { width: 200, height: 125, cell_css: 4 });
    assert.equal(metrics.timeline.length, 18);
    assert.deepEqual(readdirSync(FIXTURE_TAKE).sort(), before);
  });

  it('measures each step to its pinned numbers', () => {
    const summary = metrics!.steps.map((s) => ({
      label: s.label,
      first: s.first_change_ms,
      settle: s.settle_ms,
      changes: s.changes,
      missed: s.pacing?.missed_frames ?? null,
      flashes: s.flashes.length,
      blanks: s.blanks.length,
      later: s.later_changes,
    }));
    assert.deepEqual(summary, [
      {
        label: 'hover nav(Notes)',
        first: 411.2,
        settle: 779.6,
        changes: 2,
        missed: null,
        flashes: 0,
        blanks: 0,
        later: 0,
      },
      {
        label: 'click nav(Notes)',
        first: 22.4,
        settle: 47.2,
        changes: 2,
        missed: 0,
        flashes: 0,
        blanks: 0,
        later: 1,
      },
      {
        label: 'wait',
        first: null,
        settle: null,
        changes: 0,
        missed: null,
        flashes: 0,
        blanks: 0,
        later: 0,
      },
      {
        label: 'click search',
        first: 21.4,
        settle: 38.9,
        changes: 2,
        missed: 0,
        flashes: 0,
        blanks: 0,
        later: 1,
      },
      {
        label: 'type ab',
        first: 22.6,
        settle: 38.1,
        changes: 2,
        missed: 0,
        flashes: 1,
        blanks: 0,
        later: 1,
      },
      {
        label: 'key Escape',
        first: 20,
        settle: 20,
        changes: 1,
        missed: null,
        flashes: 0,
        blanks: 0,
        later: 1,
      },
    ]);
  });

  it('finds the search results drawn for one frame between two keys', () => {
    const typed = metrics!.steps.find((s) => s.label === 'type ab');
    assert.deepEqual(typed?.flashes, [
      { at_ms: 22.6, shown_ms: 15.5, frames: 1, box: { x: 32, y: 184, w: 736, h: 316 } },
    ]);
  });

  it('is written beside a take by vidtk audit, and printed under each step', () => {
    const take = join(scratch, 'fixture.take');
    cpSync(FIXTURE_TAKE, take, { recursive: true });
    const audit = spawnSync(process.execPath, [CLI_MAIN, 'audit', take], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    assert.equal(audit.status, 0, audit.stderr);
    const written = JSON.parse(readFileSync(join(take, 'metrics.json'), 'utf8')) as Metrics;
    assert.deepEqual(written, metrics);
    assert.match(audit.stdout, /^frames \(advisory\): 18 frames at 4 CSS px a cell/m);
    assert.match(audit.stdout, /^ {5}flash at 23 ms for 16 ms \(1 frame\) in 32,184 736x316$/m);
  });
});
