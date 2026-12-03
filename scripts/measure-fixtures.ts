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
  flash?: boolean;
  blank?: boolean;
}

/** One frame of the page: its text, a bar 6 cells wide, and the flash's box if asked. */
function paint({ bar, flash = false, blank = false }: Paint): Uint8Array {
  const luma = new Uint8Array(WIDTH * HEIGHT).fill(PAPER);
  if (blank) {
    return luma;
  }
  const fill = (x0: number, y0: number, x1: number, y1: number, value: number): void => {
    for (let y = y0; y < y1; y++) {
      luma.fill(value, y * WIDTH + Math.max(0, x0), y * WIDTH + Math.min(WIDTH, x1));
    }
  };
  // Two rows of ink in every four: 39% of the page, as text is.
  for (let y = 2; y < 38; y += 4) {
    fill(4, y, 60, y + 2, INK);
  }
  fill(bar, 12, bar + 6, 28, BAR);
  if (flash) {
    const { x, y, w, h } = FLASH_BOX;
    fill(x, y, x + w, y + h, FLASH_GRAY);
  }
  return luma;
}

/** How a fixture's slide goes; every time counts from the input. */
interface Slide {
  /** When the first frame of the slide is drawn. */
  start_ms: number;
  frames: number;
  /** Frames of the slide the camera never delivered. */
  missing?: readonly number[];
  /** The frame of the slide with the flash's box, and the one drawn blank. */
  flash?: number;
  blank?: number;
}

export interface Fixture {
  about: string;
  sequence: FrameSequence;
  window: StepWindow;
}

/**
 * A still frame before the input, then the slides, at the expected interval; `repeats`
 * pruned repeats between slides, numbered as a camera that delivers every refresh would.
 */
function fixture(
  about: string,
  slides: readonly Slide[],
  options: { repeats?: number; pageStillMs?: number } = {},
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
      if (slide.missing?.includes(n) === true) {
        continue;
      }
      frames.push({
        t_ms: INPUT_MS + slide.start_ms + n * FRAME_MS,
        index,
        luma: paint({
          bar: SLIDE_FROM + Math.round((SLIDE_CELLS * moved) / total),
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
    window: {
      step: 0,
      label: about,
      anchor: 'input',
      anchor_ms: INPUT_MS,
      end_ms: END_MS,
      page_still_at_ms: options.pageStillMs === undefined ? null : INPUT_MS + options.pageStillMs,
      page: null,
      region: null,
    },
  };
}

const SLIDE: Slide = { start_ms: 2 * FRAME_MS, frames: 10 };

/** Every fixture by name: the clean control first, then one defect each. */
export const FIXTURES = {
  clean: fixture('a bar slides for 10 frames from 33 ms after the input, at 60 Hz', [SLIDE]),
  stall: fixture('the slide, with 2 frames in its middle never delivered', [
    { ...SLIDE, missing: [4, 5] },
  ]),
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
