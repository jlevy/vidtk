/**
 * The frame analysers (src/measure/): each defect's synthetic fixture
 * (`scripts/measure-fixtures.ts`) must trip its analyser and the clean control must trip
 * none; a gap while the page is still must not read as a stall; the track places each
 * step as the page helper does; and, where ffmpeg is installed, the real fixture take
 * decodes and measures to its pinned numbers.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
  DEFAULT_PARAMETERS,
  FLASH_TILE_CELLS,
  type FrameSequence,
  type LumaFrame,
  type StepWindow,
} from '../src/measure/analyse.js';
import {
  analysisGrid,
  CELL_CSS_PX,
  decodeFrames,
  MAX_DECODED_BYTES,
} from '../src/measure/decode.js';
import { metricsSummary, stepMetricLines } from '../src/measure/report.js';
import {
  cameraOrder,
  type Metrics,
  measureTake,
  METRICS_VERSION,
  parametersForCell,
  stepWindows,
} from '../src/measure/take.js';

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
  inputs_ms: [1000],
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
    assert.deepEqual(gap.unexplained_gaps_ms, []);
    const { sequence, window } = FIXTURES['still-gap'];
    const [withoutPage] = analyseFrames(sequence, [{ ...window, page_still_at_ms: null }]).steps;
    assert.equal(withoutPage?.settle_ms, gap.settle_ms);
    assert.equal(withoutPage.settled, true, 'pruned repeats account for the held content');
    assert.equal(withoutPage.pacing?.missed_frames, 0);
  });

  it.each([166.7, 250])(
    'marks resumed activity across an unexplained %s ms gap incomplete',
    (gap) => {
      const times = [16.7, 33.4, 50.1, 50.1 + gap, 66.8 + gap, 83.5 + gap];
      const frames: LumaFrame[] = [
        { t_ms: 900, index: 0, luma: new Uint8Array(128).fill(20) },
        ...times.map((t, k) => ({
          t_ms: 1000 + t,
          index: k + 1,
          luma: new Uint8Array(128).fill(40 + k * 20),
        })),
      ];
      const sequence = { width: 16, height: 8, cell_css: 1, frames };
      const [uncertain] = analyseFrames(sequence, [step()]).steps;
      assert.equal(uncertain?.settled, false);
      assert.equal(uncertain.pacing, null, 'the omitted interval cannot support clean pacing');
      near(uncertain.settle_ms, times.at(-1)!);
      assert.equal(uncertain.first_change_ms, 16.7);
      assert.equal(uncertain.changes, 6);
      assert.equal(uncertain.later_changes, 0, 'resumed activity remains part of the response');
      assert.deepEqual(uncertain.unexplained_gaps_ms, [gap]);
      const text = stepMetricLines(uncertain).join('\n');
      assert.match(text, /settle .* \(unconfirmed\)/);
      assert.match(text, /pacing: incomplete; 1 unexplained gap/);
      assert.doesNotMatch(text, /0 frames missed/);

      const measured: Metrics = {
        kind: 'vidtk.metrics',
        metrics_version: METRICS_VERSION,
        title: null,
        backend: null,
        camera: null,
        frames: frames.length,
        grid: { width: 16, height: 8, cell_css: 1 },
        reordered: 0,
        parameters: DEFAULT_PARAMETERS,
        steps: [uncertain, measureFixture('clean')],
        timeline: [],
      };
      assert.match(metricsSummary(measured), /pacing incomplete in 1 step/);
      assert.doesNotMatch(metricsSummary(measured), /0 frames missed/);

      const repeated = (count: number): FrameSequence => ({
        ...sequence,
        frames: frames.map((frame, i) => ({ ...frame, index: i + (i >= 4 ? count : 0) })),
      });
      const [sparseRepeats] = analyseFrames(repeated(1), [step()]).steps;
      assert.deepEqual(
        sparseRepeats?.unexplained_gaps_ms,
        [gap],
        'one repeat cannot explain the gap',
      );
      assert.equal(sparseRepeats.pacing, null);
      const [observedHold] = analyseFrames(repeated(Math.round(gap / FRAME_MS) - 1), [
        step(),
      ]).steps;
      assert.deepEqual(observedHold?.unexplained_gaps_ms, []);
      assert.equal(observedHold.settled, true);
      assert.equal(observedHold.pacing?.missed_frames, 0);

      const [input] = analyseFrames(sequence, [step({ inputs_ms: [1000, 1100] })]).steps;
      assert.ok(input !== undefined);
      near(input.settle_ms, times.at(-1)!);
      assert.equal(input.settled, true);
      assert.deepEqual(input.unexplained_gaps_ms, []);
      assert.equal(input.pacing?.runs, 2);
      assert.equal(input.pacing.missed_frames, 0, 'the gap waited on a new input');

      const [page] = analyseFrames(sequence, [step({ page_still_at_ms: 1160 })]).steps;
      assert.equal(page?.settle_ms, 50.1);
      assert.equal(page.settled, true);
      assert.deepEqual(page.unexplained_gaps_ms, []);
      assert.equal(page.later_changes, 3);
      assert.equal(page.pacing?.missed_frames, 0, 'the gap crossed the page’s still boundary');

      const [latePage] = analyseFrames(sequence, [step({ page_still_at_ms: 1500 })]).steps;
      assert.equal(latePage?.settled, false, 'a later page still does not explain an earlier gap');
      assert.deepEqual(latePage.unexplained_gaps_ms, [gap]);
      assert.equal(latePage.pacing, null);
    },
  );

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

  it('do not count the pause between keys as a stall, and find one between them', () => {
    const typing = measureFixture('typing');
    assert.equal(typing.pacing?.runs, 5, 'each key’s response is a run of its own');
    assert.equal(typing.pacing.missed_frames, 0);
    assert.equal(typing.pacing.longest_stall_ms, 0);
    const stalled = measureFixture('typing-stall');
    assert.equal(stalled.pacing?.missed_frames, 1);
    near(stalled.pacing.longest_stall_ms, 2 * FRAME_MS);
  });

  it('do not count the pause between keys as a stall when each key draws one frame', () => {
    // Five glyphs 55 ms apart, as typing at 220 words a minute draws them: once read as 8
    // missed frames and a hitch of 606 ms/s.
    const glyphs = (count: number): Uint8Array => {
      const luma = new Uint8Array(16 * 8).fill(240);
      for (let g = 0; g < count; g++) {
        luma[16 + g] = 40;
        luma[32 + g] = 40;
      }
      return luma;
    };
    const keys = [0, 1, 2, 3, 4].map((k) => 1000 + 55 * k);
    const frames: LumaFrame[] = [
      { t_ms: 900, index: null, luma: glyphs(0) },
      ...keys.map((key, k) => ({ t_ms: key + 16, index: null, luma: glyphs(k + 1) })),
    ];
    const [typed] = analyseFrames({ width: 16, height: 8, cell_css: 1, frames }, [
      step({ page_still_at_ms: 1306, inputs_ms: keys }),
    ]).steps;
    assert.equal(typed?.changes, 5);
    assert.equal(typed.pacing, null, 'no change follows another without a key between');
  });

  it('follow a gradual change from the baseline to the final frame', () => {
    const fade = measureFixture('fade');
    // Paper dims past the threshold 7 frames after the input (by 6), and is within it of the
    // final frame 26 frames after (by 4); every frame between moved, by 1 to 5 levels.
    near(fade.first_change_ms, 7 * FRAME_MS);
    near(fade.settle_ms, 26 * FRAME_MS);
    assert.equal(fade.changes, 20);
    assert.equal(fade.pacing?.missed_frames, 0);
    const stalled = measureFixture('fade-stall');
    assert.equal(stalled.pacing?.missed_frames, 2);
    near(stalled.pacing.longest_stall_ms, 3 * FRAME_MS);
  });

  it('count every frame of a linear fade that moves each frame by less than the threshold', () => {
    // 240 to 40 over 45 frames, 4 or 5 levels a frame: once read as 20 changes and 23
    // missed frames.
    const frames: LumaFrame[] = [{ t_ms: 900, index: null, luma: new Uint8Array(128).fill(240) }];
    for (let n = 1; n <= 45; n++) {
      const value = Math.round(240 - (200 * n) / 45);
      frames.push({
        t_ms: 1000 + n * FRAME_MS,
        index: null,
        luma: new Uint8Array(128).fill(value),
      });
    }
    const [faded] = analyseFrames({ width: 16, height: 8, cell_css: 1, frames }, [
      step({ end_ms: 2500, page_still_at_ms: 1000 + 45 * FRAME_MS + 70 }),
    ]).steps;
    near(faded?.first_change_ms, 2 * FRAME_MS);
    near(faded?.settle_ms, 44 * FRAME_MS);
    assert.equal(faded?.changes, 43);
    assert.equal(faded.pacing?.missed_frames, 0);
  });
});

describe('the camera’s order', () => {
  // Each glyph is 2×2 dark cells in a tile of its own; the camera drew 0 to 4 glyphs in
  // frames 0 to 4, but frame 3's time went back before frame 2's.
  const glyphs = (t_ms: number, index: number): LumaFrame => {
    const luma = new Uint8Array(40 * 8).fill(240);
    for (let g = 0; g < index; g++) {
      for (const cell of [80, 81, 120, 121]) {
        luma[cell + 8 * g] = 40;
      }
    }
    return { t_ms, index, luma };
  };
  const byTime = [
    glyphs(900, 0),
    glyphs(1025, 1),
    glyphs(1042, 3),
    glyphs(1050, 2),
    glyphs(1066, 4),
  ];
  const window = step({ page_still_at_ms: 1140 });

  it('puts frames back in it, with no time earlier than the frame before', () => {
    const files = byTime.map((frame) => ({
      file: `${String(frame.index)}.jpg`,
      t_ms: frame.t_ms,
      index: frame.index,
    }));
    const { frames, reordered } = cameraOrder(files);
    assert.equal(reordered, 1);
    assert.deepEqual(
      frames.map((frame) => [frame.index, frame.t_ms]),
      [
        [0, 900],
        [1, 1025],
        [2, 1050],
        [3, 1050],
        [4, 1066],
      ],
    );
    const inOrder = frames.map((frame) => ({
      ...byTime.find((f) => f.index === frame.index)!,
      ...frame,
    }));
    const [typed] = analyseFrames({ width: 40, height: 8, cell_css: 1, frames: inOrder }, [
      window,
    ]).steps;
    assert.deepEqual(typed?.flashes, [], 'a glyph drawn before its neighbour is no flash');
    assert.equal(typed.repeats, 0);
    const unnumbered = files.map((file) => ({
      ...file,
      index: file.index === 2 ? null : file.index,
    }));
    assert.deepEqual(cameraOrder(unnumbered), { frames: unnumbered, reordered: 0 });
  });

  it('counts repeats from the highest number before a frame', () => {
    const { timeline } = analyseFrames({ width: 40, height: 8, cell_css: 1, frames: byTime }, []);
    assert.deepEqual(
      timeline.map((entry) => entry.repeats),
      [0, 0, 1, 0, 0],
      'frame 4 follows 3, whatever came between',
    );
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

  it('keeps the flash tiles their size in CSS px at a larger cell', () => {
    for (const cell of [CELL_CSS_PX, 2 * CELL_CSS_PX, 4 * CELL_CSS_PX]) {
      const tile = parametersForCell(DEFAULT_PARAMETERS, cell).flash_tile_cells;
      assert.equal(tile * cell, FLASH_TILE_CELLS * CELL_CSS_PX);
    }
    assert.equal(parametersForCell(DEFAULT_PARAMETERS, 1024).flash_tile_cells, 1);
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

  it('carries every input each step sent, which bounds its runs of changes', () => {
    const typed = windows[4]!;
    assert.deepEqual(
      typed.inputs_ms.map((t) => Math.round(t * 10) / 10),
      [4712.9, 4715.6, 4740.5, 4741.9],
      'a and b, each down and up',
    );
    assert.deepEqual(windows[2]!.inputs_ms, [], 'a step with no input');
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

  it('says why when an ffmpeg on PATH cannot start', () => {
    const scratch = mkdtempSync(join(tmpdir(), 'vidtk-measure-test-'));
    try {
      const take = join(scratch, 'fixture.take');
      cpSync(FIXTURE_TAKE, take, { recursive: true });
      // Executable, but its interpreter is missing: the spawn itself fails, and leaves
      // ffmpeg's output streams null.
      const bin = join(scratch, 'bin');
      mkdirSync(bin);
      writeFileSync(join(bin, 'ffmpeg'), '#!/nonexistent/interpreter\n', { mode: 0o755 });
      const audit = spawnSync(process.execPath, [CLI_MAIN, 'audit', take], {
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1', PATH: bin },
      });
      assert.equal(audit.status, 0, audit.stderr);
      assert.match(
        audit.stdout,
        /^frames: not measured: ffmpeg could not decode the frames to measure: spawnSync \S*ffmpeg E[A-Z]+$/m,
      );
      assert.match(audit.stdout, /^ 6 key Escape/m);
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

  it('decodes PNG frames, whose concat warnings once overran the output bound', () => {
    // A PNG in a concat list has no duration, and ffmpeg's warnings about it counted
    // against the decoded bytes' bound and stopped it with ENOBUFS (DECODE_STDERR_BYTES).
    const take = join(scratch, 'png.take');
    const directory = join(take, 'frames');
    const source = join(PACKAGE_ROOT, 'tests/fixtures/embed/demo.png');
    mkdirSync(directory, { recursive: true });
    const frames = Array.from({ length: 5 }, (_, index) => {
      const file = `${String(index)}.png`;
      cpSync(source, join(directory, file));
      return { file, t_ms: index * FRAME_MS, index };
    });
    const sequence = decodeFrames(take, frames, { width: 20, height: 20, cell_css: 4 });
    assert.equal(sequence.frames.length, frames.length);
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
        // The second change answers the second key, sent between the two: no motion.
        missed: null,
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

  it('is written into a take by vidtk audit, and printed under each step', () => {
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

  it('keeps app observations when the calibration file is unreadable', () => {
    const take = join(scratch, 'unverified.take');
    const profile = join(scratch, 'invalid-calibration.json');
    cpSync(FIXTURE_TAKE, take, { recursive: true });
    writeFileSync(profile, '{');
    const audit = spawnSync(
      process.execPath,
      [CLI_MAIN, '--json', 'audit', take, '--calibration', profile],
      { encoding: 'utf8' },
    );
    assert.equal(audit.status, 1, audit.stderr);
    const result = JSON.parse(audit.stdout) as {
      calibration: { matched: boolean; problems: string[] };
      metrics: Metrics;
    };
    assert.equal(result.calibration.matched, false);
    assert.match(result.calibration.problems.join(), /cannot read a calibration report/);
    assert.equal(result.metrics.frames, metrics?.frames);
  });

  it('audits a take whose frames cannot be measured, and says why', () => {
    const take = join(scratch, 'missing-frame.take');
    cpSync(FIXTURE_TAKE, take, { recursive: true });
    rmSync(join(take, 'frames', '000005.jpg'));
    const audit = spawnSync(process.execPath, [CLI_MAIN, 'audit', take], {
      encoding: 'utf8',
      env: { ...process.env, NO_COLOR: '1' },
    });
    assert.equal(audit.status, 0, audit.stderr);
    assert.match(
      audit.stdout,
      /^frames: not measured: the take frame 000005\.jpg must be a regular file$/m,
    );
    assert.match(audit.stdout, /^ 6 key Escape/m);
    assert.ok(!existsSync(join(take, 'metrics.json')));
  });

  it.skipIf(process.getuid?.() === 0)('prints the metrics of a take it cannot write into', () => {
    const take = join(scratch, 'read-only.take');
    cpSync(FIXTURE_TAKE, take, { recursive: true });
    chmodSync(take, 0o555);
    try {
      const audit = spawnSync(process.execPath, [CLI_MAIN, 'audit', take], {
        encoding: 'utf8',
        env: { ...process.env, NO_COLOR: '1' },
      });
      assert.equal(audit.status, 0, audit.stderr);
      assert.match(audit.stdout, /^frames \(advisory\): 18 frames/m);
      assert.match(audit.stderr, /^warning: could not write .*metrics\.json: /m);
    } finally {
      chmodSync(take, 0o755);
    }
    assert.ok(!existsSync(join(take, 'metrics.json')));
  });

  it('measures in the camera’s order a track whose frame times went backwards', () => {
    // Frame 13, the second key's, stamped 5 ms before frame 12, the flash before it.
    const records = readTrack(join(FIXTURE_TAKE, 'track.jsonl')).map((record) =>
      record.kind === 'frame' && record.index === 13 ? { ...record, t: 4.7305 } : record,
    );
    const inverted = [...records].sort((a, b) => a.t - b.t);
    const measured = measureTake(FIXTURE_TAKE, inverted);
    assert.equal(measured?.reordered, 1);
    const indices = measured.timeline.map((entry) => entry.index ?? -1);
    assert.deepEqual(
      indices,
      [...indices].sort((a, b) => a - b),
    );
    assert.equal(
      measured.steps.reduce((sum, s) => sum + s.repeats, 0),
      0,
      'a frame number that went back is no repeat',
    );
    const typed = measured.steps.find((s) => s.label === 'type ab');
    assert.equal(typed?.flashes.length, 1, 'the one flash, and no other');
    assert.match(metricsSummary(measured), /; 1 frame out of the camera's order, measured in it$/);
  });
});
