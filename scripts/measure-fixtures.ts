/**
 * The synthetic frame sequences that prove the frame analysers (src/measure/analyse.ts):
 * for each defect, a sequence with that defect, which must trip its analyser, beside a
 * clean control, which must trip none. They are made in code, with exact defects and no
 * image files, so the unit tests (`tests/measure.test.ts`) and the golden session
 * (`tests/golden/measure.tryscript.md`) share them and run where ffmpeg is not installed.
 *
 *   node dist/scripts/measure-fixtures.js [--json] [name...]
 *
 * prints each named fixture's step the way `vidtk audit` prints a step's frames, or with
 * `--json` its metrics; with no name, every fixture.
 */

import {
  analyseFrames,
  type FrameSequence,
  type LumaFrame,
  type PageFrame,
  type StepMetrics,
  type StepWindow,
} from '../src/measure/analyse.js';
import { stepMetricLines } from '../src/measure/report.js';

/** The page: cells of one CSS px each, light paper with lines of dark text. */
export const WIDTH = 64;
export const HEIGHT = 40;
const PAPER = 240;
const INK = 60;
const BAR = 20;
/** A box drawn for one frame, gray on the text, in the page's lower right. */
export const FLASH_BOX = { x: 44, y: 30, w: 16, h: 8 };
const FLASH_GRAY = 140;
/** The expected frame interval, at 60 Hz. */
export const FRAME_MS = 1000 / 60;
/** When each fixture's input is sent, and when its step ends. */
export const INPUT_MS = 1000;
export const END_MS = 1800;
/** How far the bar slides: from column 2 to column 50. */
const SLIDE_FROM = 2;
const SLIDE_CELLS = 48;

interface Paint {
  /** The bar's left column. */
  bar: number;
  /** Whether the bar fills from its start to there, as a progress bar does, or slides. */
  grow?: boolean;
  flash?: boolean;
  blank?: boolean;
}

/** Fill columns x0..x1 of rows y0..y1 of a page with `value`. */
function fill(
  luma: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  value: number,
): void {
  for (let y = y0; y < y1; y++) {
    luma.fill(value, y * WIDTH + Math.max(0, x0), y * WIDTH + Math.min(WIDTH, x1));
  }
}

/** One frame of the page: its text, a bar 6 cells wide, and the flash's box if asked. */
function paint({ bar, grow = false, flash = false, blank = false }: Paint): Uint8Array {
  const luma = new Uint8Array(WIDTH * HEIGHT).fill(PAPER);
  if (blank) {
    return luma;
  }
  // Two rows of ink in every four: 39% of the page, as text is.
  for (let y = 2; y < 38; y += 4) {
    fill(luma, 4, y, 60, y + 2, INK);
  }
  fill(luma, grow ? SLIDE_FROM : bar, 12, bar + 6, 28, BAR);
  if (flash) {
    const { x, y, w, h } = FLASH_BOX;
    fill(luma, x, y, x + w, y + h, FLASH_GRAY);
  }
  return luma;
}

/** How a fixture's slide goes; every time counts from the input. */
interface Slide {
  /** When the first frame of the slide is drawn. */
  start_ms: number;
  frames: number;
  /** Frames of the slide the camera never delivered, though the page drew them. */
  missing?: readonly number[];
  /** Frames the page never drew, its main thread blocked: none delivered, none in its log. */
  blocked?: readonly number[];
  /**
   * Frames from `[0]` on delivered `[1]` ms later than their refresh, each entry adding to
   * those before it: a frame late on its own is one entry, and its opposite for the next.
   */
  delays?: readonly (readonly [number, number])[];
  /** The frame of the slide with the flash's box, and the one drawn blank. */
  flash?: number;
  blank?: number;
  /** Whether the bar fills rather than slides (`Paint`). */
  grow?: boolean;
}

/**
 * How far behind the page the camera delivers in a fixture's page log: the page drew each
 * frame this long before the camera's time for it, as the screencast's did, 21 to 31 ms
 * (docs/project/research/research-2026-12-02-capture-calibration.md).
 */
export const PAGE_LAG_MS = 25;

/**
 * How soon after the late frame of a hitch the screencast delivers the next one: 3 ms, in
 * the 2.0 to 8.1 ms measured (`presentationEvents`, src/measure/analyse.ts).
 */
export const BUNCH_MS = 3;

/**
 * Frame `n`, the first after a block, delivered `heldMs` after frame `before`, the last
 * before it, and the frame after it `bunchMs` later; every later frame keeps its time.
 */
function heldUntil(before: number, n: number, heldMs: number, bunchMs: number): [number, number][] {
  const first = heldMs - (n - before) * FRAME_MS;
  const second = heldMs + bunchMs - (n + 1 - before) * FRAME_MS;
  return [
    [n, first],
    [n + 1, second - first],
    [n + 2, -second],
  ];
}

/** How the page helper's log over a fixture goes (`pageLog`). */
interface PageLog {
  /** Every frame changing, as a page that changes its DOM every frame without showing it. */
  busy?: boolean;
  /** The first frame logged, counted from the input, as a helper that loaded late. */
  from_ms?: number;
}

/**
 * The page helper's log over a fixture: a frame every refresh from 100 ms before the input
 * to the step's end, `PAGE_LAG_MS` before the camera's time for it, changing while a slide
 * runs (its motion is the page's own, as a CSS transition's is) and quiet otherwise; none
 * for a frame the page never drew.
 */
function pageLog(slides: readonly Slide[], options: PageLog = {}): PageFrame[] {
  const log: PageFrame[] = [];
  for (let k = -6; INPUT_MS + k * FRAME_MS <= END_MS; k++) {
    const t = k * FRAME_MS;
    const slide = slides.find(
      (each) => t > each.start_ms - 1 && t < each.start_ms + each.frames * FRAME_MS - 1,
    );
    const n = slide === undefined ? null : Math.round((t - slide.start_ms) / FRAME_MS);
    if (slide?.blocked?.includes(n!) === true || t - PAGE_LAG_MS < (options.from_ms ?? -Infinity)) {
      continue;
    }
    log.push({
      t_ms: INPUT_MS + t - PAGE_LAG_MS,
      quiet: slide === undefined && options.busy !== true,
    });
  }
  return log;
}

export interface Fixture {
  about: string;
  sequence: FrameSequence;
  window: StepWindow;
}

/** The step every fixture measures: from the input to `END_MS`, over the whole frame. */
function stepWindow(
  about: string,
  options: {
    pageStillMs?: number | undefined;
    inputsMs?: readonly number[];
    pageFrames?: readonly PageFrame[];
  } = {},
): StepWindow {
  return {
    step: 0,
    label: about,
    anchor: 'input',
    anchor_ms: INPUT_MS,
    end_ms: END_MS,
    page_still_at_ms: options.pageStillMs === undefined ? null : INPUT_MS + options.pageStillMs,
    page: null,
    region: null,
    inputs_ms: options.inputsMs ?? [INPUT_MS],
    page_frames: options.pageFrames ?? [],
  };
}

/**
 * A still frame before the input, then the slides, at the expected interval; `repeats`
 * pruned repeats between slides, numbered as a camera that delivers every refresh would;
 * with `page`, the page helper's log beside them; and `inputsMs`, the inputs sent, counted
 * from the first, when there are more.
 */
function fixture(
  about: string,
  slides: readonly Slide[],
  options: {
    repeats?: number;
    pageStillMs?: number;
    page?: boolean | PageLog;
    inputsMs?: readonly number[];
  } = {},
): Fixture {
  const frames: LumaFrame[] = [
    { t_ms: INPUT_MS - 100, index: 0, luma: paint({ bar: SLIDE_FROM }) },
  ];
  const total = slides.reduce((sum, slide) => sum + slide.frames, 0);
  let moved = 0;
  let index = 1;
  for (const [s, slide] of slides.entries()) {
    if (s > 0) {
      index += options.repeats ?? 0;
    }
    for (let n = 0; n < slide.frames; n++) {
      moved += 1;
      // A frame the camera never delivered has no number: the screencast numbers what it sends.
      if (slide.missing?.includes(n) === true || slide.blocked?.includes(n) === true) {
        continue;
      }
      const delay = (slide.delays ?? [])
        .filter(([from]) => n >= from)
        .reduce((sum, [, ms]) => sum + ms, 0);
      frames.push({
        t_ms: INPUT_MS + slide.start_ms + n * FRAME_MS + delay,
        index,
        luma: paint({
          bar: SLIDE_FROM + Math.round((SLIDE_CELLS * moved) / total),
          grow: slide.grow === true,
          flash: slide.flash === n,
          blank: slide.blank === n,
        }),
      });
      index += 1;
    }
  }
  return {
    about,
    sequence: { width: WIDTH, height: HEIGHT, cell_css: 1, frames },
    window: stepWindow(about, {
      pageStillMs: options.pageStillMs,
      ...(options.page === undefined || options.page === false
        ? {}
        : { pageFrames: pageLog(slides, options.page === true ? {} : options.page) }),
      ...(options.inputsMs === undefined
        ? {}
        : { inputsMs: options.inputsMs.map((t) => INPUT_MS + t) }),
    }),
  };
}

const SLIDE: Slide = { start_ms: 2 * FRAME_MS, frames: 10 };

/** Two slides of 5 frames 120 ms apart: past the still window, inside `STALL_MAX_MS`. */
const PAUSE: readonly Slide[] = [
  { start_ms: 2 * FRAME_MS, frames: 5 },
  { start_ms: 2 * FRAME_MS + 4 * FRAME_MS + 120, frames: 5 },
];

/** Frames `from` to `from + count - 1`. */
const span = (from: number, count: number): number[] =>
  Array.from({ length: count }, (_, k) => from + k);

/**
 * The slide with its main thread blocked for `frames` frames from its fifth, as the
 * calibration's hitch blocks it: the frame drawn when the block ends is delivered late,
 * `BUNCH_MS` before the next, which keeps its time, so the gap before it holds
 * `frames + 2` intervals less `BUNCH_MS`.
 */
const lateAfter = (frames: number): Slide => ({
  ...SLIDE,
  blocked: span(4, frames),
  delays: heldUntil(3, 4 + frames, (frames + 2) * FRAME_MS - BUNCH_MS, BUNCH_MS),
});

/** Keys this far apart, about 220 words a minute; each key's up follows its down. */
export const KEY_MS = 55;
const KEYS = 5;
const KEY_UP_MS = 2;

/**
 * A search field holding `glyphs` glyphs, and `results` rows of results below it, two
 * rows down when `shifted`.
 */
function field(glyphs: number, results: number, shifted = false): Uint8Array {
  const luma = new Uint8Array(WIDTH * HEIGHT).fill(PAPER);
  for (let g = 0; g < glyphs; g++) {
    fill(luma, 4 + 6 * g, 4, 8 + 6 * g, 10, INK);
  }
  const top = shifted ? 16 : 14;
  for (let r = 0; r < results; r++) {
    fill(luma, 4, top + 4 * r, 60, top + 2 + 4 * r, INK);
  }
  return luma;
}

/**
 * Five keys `KEY_MS` apart, the page still between them: each key draws its glyph a frame
 * after it, and a row of results the frame after that, or `late` frames later for the key
 * numbered `lateKey`.
 */
function typing(about: string, options: { lateKey?: number; late?: number } = {}): Fixture {
  const frames: LumaFrame[] = [{ t_ms: INPUT_MS - 100, index: 0, luma: field(0, 0) }];
  const inputs: number[] = [];
  for (let k = 0; k < KEYS; k++) {
    const key = INPUT_MS + k * KEY_MS;
    inputs.push(key, key + KEY_UP_MS);
    const rows = options.lateKey === k ? 2 + (options.late ?? 0) : 2;
    frames.push(
      { t_ms: key + FRAME_MS, index: frames.length, luma: field(k + 1, k) },
      { t_ms: key + rows * FRAME_MS, index: frames.length + 1, luma: field(k + 1, k + 1) },
    );
  }
  return {
    about,
    sequence: { width: WIDTH, height: HEIGHT, cell_css: 1, frames },
    window: stepWindow(about, { inputsMs: inputs }),
  };
}

/** Keys this far apart, a typist's pause between words, longer than the still window. */
export const SLOW_KEY_MS = 150;

/**
 * Five keys `SLOW_KEY_MS` apart, each drawing its glyph and replacing every row of results
 * in one frame a frame after it, so the change at each key goes on in the cells the one
 * before it moved; the page's log changing throughout, as a page that keeps re-rendering.
 * Only the keys part the changes into runs.
 */
function slowTyping(about: string): Fixture {
  const frames: LumaFrame[] = [{ t_ms: INPUT_MS - 100, index: 0, luma: field(0, 0) }];
  const inputs: number[] = [];
  for (let k = 0; k < KEYS; k++) {
    const key = INPUT_MS + k * SLOW_KEY_MS;
    inputs.push(key, key + KEY_UP_MS);
    frames.push({ t_ms: key + FRAME_MS, index: k + 1, luma: field(k + 1, 4, k % 2 === 1) });
  }
  const pageFrames: PageFrame[] = [];
  for (let t = INPUT_MS - 100; t <= END_MS; t += FRAME_MS) {
    pageFrames.push({ t_ms: t - PAGE_LAG_MS, quiet: false });
  }
  return {
    about,
    sequence: { width: WIDTH, height: HEIGHT, cell_css: 1, frames },
    window: stepWindow(about, { inputsMs: inputs, pageFrames }),
  };
}

/**
 * A loading message drawn a frame after the input, and `gapMs` later the results drawn
 * over it, each in one frame: two effects with a pause between them. The page helper's
 * log is quiet while the page waits on the network, then has no frame for `blockMs` while
 * its main thread renders the response, up to the frame that draws the results.
 */
export function blockPause(about: string, gapMs: number, blockMs: number): Fixture {
  const loading = field(0, 0);
  fill(loading, 4, 14, 30, 16, INK);
  const results = field(0, 0);
  fill(results, 4, 14, 60, 30, FLASH_GRAY);
  const loadAt = 2 * FRAME_MS;
  const frames: LumaFrame[] = [
    { t_ms: INPUT_MS - 100, index: 0, luma: field(0, 0) },
    { t_ms: INPUT_MS + loadAt, index: 1, luma: loading },
    { t_ms: INPUT_MS + loadAt + gapMs, index: 2, luma: results },
  ];
  const drawn = [loadAt, loadAt + gapMs].map((t) => INPUT_MS + t - PAGE_LAG_MS);
  const pageFrames: PageFrame[] = [];
  for (let t = INPUT_MS - 100; t <= END_MS; t += FRAME_MS) {
    if (t > drawn[1]! - blockMs && t < drawn[1]! - FRAME_MS / 2) {
      continue;
    }
    pageFrames.push({ t_ms: t, quiet: !drawn.some((at) => Math.abs(t - at) < FRAME_MS / 2) });
  }
  return {
    about,
    sequence: { width: WIDTH, height: HEIGHT, cell_css: 1, frames },
    window: stepWindow(about, { pageStillMs: loadAt + gapMs + 100, pageFrames }),
  };
}

/** How far the fade dims the page's paper, of 255, and over how many frames. */
const FADE_LEVELS = 80;
const FADE_FRAMES = 30;

/**
 * The page dimming by `FADE_LEVELS` with ease-in-out over `FADE_FRAMES` frames from 33 ms
 * after the input, each frame a little darker than the last: its paper by 1 to 5 levels,
 * most frames within the change threshold. A frame that repeats the one before is pruned, as a take prunes it,
 * and leaves a jump in the camera's numbers; a frame never delivered leaves none.
 */
function fade(about: string, missing: readonly number[] = []): Fixture {
  const ease = (u: number): number => (u < 0.5 ? 2 * u * u : 1 - 2 * (1 - u) * (1 - u));
  const dimmed = (n: number): Uint8Array => {
    const keep = 1 - (FADE_LEVELS / PAPER) * ease(n / FADE_FRAMES);
    return paint({ bar: SLIDE_FROM }).map((value) => Math.round(value * keep));
  };
  const frames: LumaFrame[] = [{ t_ms: INPUT_MS - 100, index: 0, luma: dimmed(0) }];
  let index = 0;
  for (let n = 1; n <= FADE_FRAMES; n++) {
    if (missing.includes(n)) {
      continue;
    }
    index += 1;
    const luma = dimmed(n);
    if (luma.some((value, cell) => value !== frames.at(-1)!.luma[cell])) {
      frames.push({ t_ms: INPUT_MS + (n + 1) * FRAME_MS, index, luma });
    }
  }
  return {
    about,
    sequence: { width: WIDTH, height: HEIGHT, cell_css: 1, frames },
    window: stepWindow(about),
  };
}

/** Every fixture by name: each clean control first, then one defect each. */
export const FIXTURES = {
  clean: fixture('a bar slides for 10 frames from 33 ms after the input, at 60 Hz', [SLIDE]),
  stall: fixture('the slide, with 2 frames in its middle never delivered', [
    { ...SLIDE, missing: [4, 5] },
  ]),
  late1: fixture('the slide, blocked for 1 frame, its next frame late and bunched', [lateAfter(1)]),
  late2: fixture('the slide, blocked for 2 frames, its next frame late and bunched', [
    lateAfter(2),
  ]),
  late4: fixture('the slide, blocked for 4 frames, its next frame late and bunched', [
    lateAfter(4),
  ]),
  'stall-fast': fixture(
    'the stall, the frame after it 10 ms after the one before, on time for its refresh',
    [{ ...SLIDE, missing: [4, 5], delays: [[7, 10 - FRAME_MS]] }],
  ),
  'clean-page': fixture('the slide, with the page helper’s log', [SLIDE], { page: true }),
  'stall4-long': fixture(
    'the slide, blocked for 4 frames and held 100.3 ms, with the page helper’s log',
    [{ ...SLIDE, blocked: span(4, 4), delays: heldUntil(3, 8, 100.3, 2.9) }],
    { page: true },
  ),
  'stall6-long': fixture('a slide of 14 frames, blocked for 6, with no page log', [
    { ...SLIDE, frames: 14, blocked: span(4, 6) },
  ]),
  pause: fixture('two slides 120 ms apart, the page helper’s log quiet between them', PAUSE, {
    pageStillMs: 500,
    page: true,
  }),
  'pause-busy': fixture(
    'two slides 200 ms apart, the page helper’s log changing throughout',
    [
      { start_ms: 2 * FRAME_MS, frames: 5 },
      { start_ms: 2 * FRAME_MS + 4 * FRAME_MS + 200, frames: 5 },
    ],
    { pageStillMs: 500, page: { busy: true } },
  ),
  'pause-key': fixture(
    'the pause, a key sent in it, the page changing throughout and never still',
    PAUSE,
    { page: { busy: true }, inputsMs: [0, 6 * FRAME_MS + 60] },
  ),
  'pause-late-log': fixture('the pause, the page helper’s log starting 5 ms into it', PAUSE, {
    pageStillMs: 500,
    page: { from_ms: 6 * FRAME_MS + 5 },
  }),
  'block-pause': blockPause(
    'a loading message, and 120 ms later the results over it, the page blocked for 60',
    120,
    60,
  ),
  fill: fixture(
    'a progress bar fills for 10 frames, with the page helper’s log',
    [{ ...SLIDE, grow: true }],
    { page: true },
  ),
  'fill-stall': fixture(
    'the fill, blocked for 4 frames and held 100.3 ms, with the page helper’s log',
    [{ ...SLIDE, grow: true, blocked: span(4, 4), delays: heldUntil(3, 8, 100.3, 2.9) }],
    { page: true },
  ),
  flash: fixture('the slide, with a box drawn for one frame elsewhere on the page', [
    { ...SLIDE, flash: 4 },
  ]),
  blank: fixture('the slide, with one frame in its middle drawn blank', [{ ...SLIDE, blank: 5 }]),
  latency: fixture('the slide, starting 150 ms after the input', [{ ...SLIDE, start_ms: 150 }]),
  'slow-settle': fixture('a slower slide of 36 frames', [{ ...SLIDE, frames: 36 }]),
  'still-gap': fixture(
    'two slides 400 ms apart, the page still and its 24 repeats pruned between them',
    [
      { start_ms: 2 * FRAME_MS, frames: 5 },
      { start_ms: 2 * FRAME_MS + 4 * FRAME_MS + 400, frames: 5 },
    ],
    { repeats: 24, pageStillMs: 700 },
  ),
  typing: typing('5 keys 55 ms apart, each drawing its glyph and then a row of results'),
  'typing-stall': typing('the typing, with the third key’s row of results drawn a frame late', {
    lateKey: 2,
    late: 1,
  }),
  'typing-slow': slowTyping(
    '5 keys 150 ms apart, each redrawing the results, the page changing throughout',
  ),
  fade: fade('the page dims over 30 frames with ease-in-out, by at most 5 levels a frame'),
  'fade-stall': fade('the fade, with 2 frames in its middle never delivered', [15, 16]),
} satisfies Record<string, Fixture>;

export type FixtureName = keyof typeof FIXTURES;

const isFixtureName = (name: string): name is FixtureName => Object.hasOwn(FIXTURES, name);

/** A fixture's step, analysed with the default parameters. */
export function measureFixture(name: FixtureName): StepMetrics {
  const { sequence, window } = FIXTURES[name];
  const [step] = analyseFrames(sequence, [window]).steps;
  return step!;
}

if (process.argv[1]?.endsWith('measure-fixtures.js')) {
  const args = process.argv.slice(2);
  const json = args.includes('--json');
  const names = args.filter((arg) => arg !== '--json');
  const unknown = names.filter((name) => !isFixtureName(name));
  if (unknown.length > 0) {
    process.stderr.write(
      `measure-fixtures: no fixture named ${unknown.join(', ')}; the fixtures are ${Object.keys(FIXTURES).join(', ')}\n`,
    );
    process.exitCode = 2;
  } else {
    const chosen = (names.length === 0 ? Object.keys(FIXTURES) : names).filter(isFixtureName);
    if (json) {
      const metrics = Object.fromEntries(chosen.map((name) => [name, measureFixture(name)]));
      process.stdout.write(`${JSON.stringify(metrics, null, 2)}\n`);
    } else {
      const lines = chosen.flatMap((name) => [
        `${name}: ${FIXTURES[name].about}`,
        ...stepMetricLines(measureFixture(name), '  '),
      ]);
      process.stdout.write(`${lines.join('\n')}\n`);
    }
  }
}
