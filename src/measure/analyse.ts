/**
 * The frame-analysis core: what a take's frames show about each step's responsiveness and
 * smoothness, from the frames and their timestamps alone. It reads no file and runs no
 * program; `src/measure/decode.ts` turns a take's frames into its input and
 * `src/measure/take.ts` the track into its step windows.
 *
 * Frames are grayscale cells, each the mean of a square of the page's pixels
 * (`CELL_CSS_PX`), with the time the camera says the frame was drawn, in the camera's order
 * (src/measure/take.ts puts them in it). Two frames *differ* when at least
 * `CHANGE_MIN_CELLS` of their cells are more than `CHANGE_DELTA` apart; a frame *changed*
 * when it differs from the frame before it. A kept frame is a *display change* when at
 * least `CHANGE_MIN_CELLS` of its cells moved at all (by more than `NOISE_DELTA`) from the
 * frame before it: pruning deleted every exact repeat, so a kept frame that moved cells is
 * a new picture, however little each moved.
 *
 * Per step, from its anchor (the first input it sent, src/measure/take.ts):
 *
 * - **Baseline**: the last frame drawn by the anchor, what the step started from.
 * - **Transition**: from the first frame that differs from the baseline to when the page
 *   said it was still, where the track records it; a change after that is not the step's
 *   response (on the fixture take, the driver scrolled the page for the step's zoom 25 ms
 *   after the page's wait resolved), and is counted as a later change. Without the page's
 *   word, the transition includes the step's later display changes. Its last frame is
 *   the *final* frame. Unexplained gaps between changes leave the result unconfirmed.
 * - **First change**: the first frame that differs from the baseline, in the step's region
 *   if it has one. A gradual change, such as a fade, moves cells by less than
 *   `CHANGE_DELTA` a frame, so comparing each frame with the one before would find it late
 *   or never; against the baseline it is found once it has moved past the threshold.
 * - **Settle**: the first frame from which every frame to the final one is within
 *   `CHANGE_DELTA` of the final frame, for the same reason. The settle is confirmed when no
 *   frame differs from the final one within the still window after it.
 * - **Pacing**: inside each run of display changes from the first change to the settle,
 *   the display-change intervals; the frames missed against the expected interval (a gap
 *   of n intervals missed n - 1); the longest stall; the hitch time per second of motion
 *   (Apple's hitch ratio); and the percentage of frames dropped over the worst
 *   `DROP_WINDOW_MS` window and the 95th percentile of windows (Chromium's dropped-frame
 *   metric).
 * - **Flashes**: a change that reverts within `FLASH_MAX_FRAMES` expected intervals,
 *   judged in tiles of `FLASH_TILE_CELLS`.
 * - **Blank frames**: a frame mostly one value, between frames that are not.
 *
 * A gap is not a drop. A screencast delivers a frame only when something drew, so a long
 * gap while the page is still is correct: pacing is judged only inside runs of display
 * changes. A gap longer than the still window ends a run; if no input or pruned repeats
 * explain it, resumed activity makes settle unconfirmed and pacing incomplete. A gap
 * with an input in it, such as the pause between two keys or two wheel turns, waited on
 * the input rather than the display. A camera that delivers repeats has them pruned
 * after the take (`pruneRepeatedFrames`, src/core/frames.ts), so a repeat shows here
 * only as a jump in the camera's frame
 * numbers; its interval is counted from the frames that changed, which is the same.
 *
 * Every threshold is a named constant with the measurement that set it. They are
 * provisional: Phase B's calibration (docs/project/specs/active/
 * plan-2026-12-02-ux-smoothness-measurement.md) measures the camera's noise floor,
 * refresh, and gaps on each machine and sets them from that.
 */

/** A rectangle in the page's CSS pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** One frame of a take, decoded to cells. */
export interface LumaFrame {
  /** When the camera says it was drawn, in milliseconds on the take's clock. */
  t_ms: number;
  /**
   * The camera's number for the frame, or null: a jump past the number of the frame before
   * means that many repeats of that frame were pruned between them.
   */
  index: number | null;
  /** One byte of luma per cell, row by row. */
  luma: Uint8Array;
}

/** A take's frames on one analysis grid. */
export interface FrameSequence {
  /** Cells across and down; every frame's `luma` holds width × height of them. */
  width: number;
  height: number;
  /** CSS pixels a cell's side covers, to state regions and boxes in the page's pixels. */
  cell_css: number;
  /** In time order. */
  frames: readonly LumaFrame[];
}

/**
 * What a step's latencies count from: its first press, release, key, or wheel turn
 * (`input`); its first pointer move, for a step that sent only those (`pointer`); or its
 * beginning, for a step that sent nothing (`begin`).
 */
export type AnchorKind = 'input' | 'pointer' | 'begin';

/** The page's own times for a step, counted from the step's anchor. */
export interface PageTimes {
  first_change_ms: number | null;
  ready_ms: number | null;
  still_ms: number | null;
}

/** One step of a take, as the track places it. */
export interface StepWindow {
  step: number;
  label: string;
  anchor: AnchorKind;
  /** The anchor on the take's clock, in milliseconds. */
  anchor_ms: number;
  /** When the step ended, on the take's clock: nothing after it is the step's. */
  end_ms: number;
  /**
   * When the page's wait for the step said it was still, on the take's clock, or null:
   * the step's transition ends there.
   */
  page_still_at_ms: number | null;
  /** The page's own times, carried into the step's metrics beside the frames' own. */
  page: PageTimes | null;
  /** Where to look for change, in CSS pixels; null for the whole frame. */
  region: Box | null;
  /**
   * When the step sent each of its inputs, on the take's clock: a gap between display
   * changes with an input in it waited on the input, so it ends a run of changes rather
   * than counting as a stall.
   */
  inputs_ms: readonly number[];
}

/** The thresholds an analysis ran with, recorded beside its results. */
export interface MeasureParameters {
  expected_interval_ms: number;
  change_delta: number;
  change_min_cells: number;
  noise_delta: number;
  still_window_ms: number;
  flash_max_frames: number;
  flash_revert_fraction: number;
  flash_tile_cells: number;
  blank_fraction: number;
  blank_spread: number;
  drop_window_ms: number;
}

/**
 * The refresh rate frame intervals are judged against until a calibration measures the
 * display's: 60 Hz, the rate of the displays vidtk films on and the screencast's ceiling
 * (`video.camera.fps`). A 120 Hz display needs it passed in.
 */
export const DEFAULT_REFRESH_HZ = 60;

/**
 * A cell changed when its luma moved by more than this, of 255. Measured on
 * `tests/fixtures/same-frames-gui/take` (Chrome's screencast, JPEG at quality 90) at 4
 * CSS px a cell: JPEG ringing beside a real change moved cells by at most 2 (the caret's
 * blink moved 5 cells by 1 or 2 beside the 5 it really moved, by 33 or more), and the
 * faintest real change, a link's hover tint going, moved 139 cells by 5 to 9 and 23 more
 * by 1 to 4.
 *
 * It is not rescaled when a long take is measured at a larger cell
 * (`MAX_DECODED_BYTES`, src/measure/decode.ts): a cell twice as wide averages ringing and
 * a thin change alike over four times the pixels, and nothing has measured where the
 * threshold should sit then, so a faint or thin change can average below it. Phase B's
 * calibration measures it per cell size.
 */
export const CHANGE_DELTA = 4;

/**
 * Two frames differ when at least this many cells do. The smallest real change on the
 * fixture take, the caret's blink, moved 5 cells; 2 keeps one stray cell from counting.
 *
 * Like `CHANGE_DELTA`, it was measured at 4 CSS px a cell and is not rescaled at a larger
 * cell, where the same caret covers fewer cells: at 16 CSS px, one or two.
 */
export const CHANGE_MIN_CELLS = 2;

/**
 * The noise floor between two kept frames: a cell that moved by more than this moved. 0,
 * so any move counts. Pruning deleted every exact repeat, and a camera encodes content
 * that did not change the same way each time (the window camera's 865 repeats in 1,487
 * frames decoded equal, `pruneRepeatedFrames`, src/core/frames.ts). JPEG ringing moves
 * cells only inside the blocks a real change touched, so on its own it never makes a kept
 * frame. A gradual change moves cells by little a frame: an ease-in-out fade of 80 levels
 * over 30 frames moved them by 1 to 5 (`scripts/measure-fixtures.ts`), and a floor of 2,
 * the most ringing `CHANGE_DELTA` measured, read one of its frames as missed.
 * Inside a region, ringing from a change just outside it can move a cell on the region's
 * edge; the track names no region yet. Phase B's calibration measures each camera's floor.
 */
export const NOISE_DELTA = 0;

/**
 * Content has settled when no frame changes for this long, and inside a run of changes a
 * gap up to this long is a stall rather than a pause: 100 ms, 6 frames at 60 Hz. The page
 * helper's own still window is `wait.still_frames` page frames (4, 67 ms at 60 Hz). A
 * camera's must be longer: the screencast delivered gaps of 35 to 84 ms during a 180 ms
 * slide on a loaded Mac (Metabrowser's gui-demo), which must read as stalls in the slide,
 * not as its end.
 */
export const STILL_WINDOW_MS = 100;

/**
 * A change that reverts within this many expected frame intervals is a flash: 3, 50 ms at
 * 60 Hz. The fixture take's caret blinks every 500 ms, far outside it; its one flash, a
 * list of search results drawn for one frame between two keys, lasted 16 ms.
 */
export const FLASH_MAX_FRAMES = 3;

/**
 * A later frame reverts a change in a tile when it differs from the frame before the
 * change in no more than this fraction of the cells the change moved there. On the
 * fixture take, in tiles of 8 cells, the flash's 253 tiles reverted to within 5% of their
 * cells, while its other 10 tiles (the search field's new text) and the 40 tiles of the
 * three other pairs of changes under 50 ms apart all stayed above 50%: 0.25 sits in the
 * empty band between.
 */
export const FLASH_REVERT_FRACTION = 0.25;

/**
 * Flashes are judged in square tiles this many cells a side (32 CSS px at 4 CSS px a
 * cell), so that motion beside a flash cannot hide it. On the fixture take, tiles of 4,
 * 8, and 16 cells separated the flash from the other changes alike (the fractions above);
 * 8 is the middle, and the synthetic flash beside a sliding bar
 * (`scripts/measure-fixtures.ts`) needs the bar and the flash in different tiles. A take
 * measured at a larger cell keeps its tiles 32 CSS px a side (`measureTake`,
 * src/measure/take.ts).
 */
export const FLASH_TILE_CELLS = 8;

/**
 * A frame is blank when at least this fraction of its cells are within `BLANK_SPREAD` of
 * its commonest value. The sparsest real frame of the fixture take, a search page with
 * no results, had 86.7% of its cells within 4 levels of its background.
 */
export const BLANK_FRACTION = 0.95;

/** How far from a blank frame's commonest value a cell may be: the change threshold. */
export const BLANK_SPREAD = CHANGE_DELTA;

/**
 * Dropped frames are counted over windows this long, as Chromium's dropped-frame metric
 * does, which reports the worst window and the 95th percentile of windows.
 */
export const DROP_WINDOW_MS = 1000;

export const DEFAULT_PARAMETERS: MeasureParameters = {
  expected_interval_ms: 1000 / DEFAULT_REFRESH_HZ,
  change_delta: CHANGE_DELTA,
  change_min_cells: CHANGE_MIN_CELLS,
  noise_delta: NOISE_DELTA,
  still_window_ms: STILL_WINDOW_MS,
  flash_max_frames: FLASH_MAX_FRAMES,
  flash_revert_fraction: FLASH_REVERT_FRACTION,
  flash_tile_cells: FLASH_TILE_CELLS,
  blank_fraction: BLANK_FRACTION,
  blank_spread: BLANK_SPREAD,
  drop_window_ms: DROP_WINDOW_MS,
};

/** A change that reverted. */
export interface Flash {
  /** When it was drawn, from the step's anchor. */
  at_ms: number;
  /** How long it showed before the frame that reverted it. */
  shown_ms: number;
  /** The frames it showed in. */
  frames: number;
  /** Where it changed, in CSS pixels. */
  box: Box;
}

/** A frame mostly of one value, between frames that are not. */
export interface Blank {
  at_ms: number;
  shown_ms: number;
  frames: number;
  /** The value it was mostly, of 255. */
  value: number;
}

/** How evenly the display changed while the step's content was changing. */
export interface Pacing {
  /**
   * Runs of two or more display changes, each no more than the still window after the
   * last and with no input sent between them.
   */
  runs: number;
  /** The time spanned by the runs: the motion the pacing is judged over. */
  motion_ms: number;
  /** Every interval between consecutive display changes inside a run. */
  intervals_ms: number[];
  /** The longest interval that missed one or more expected frames; 0 when none did. */
  longest_stall_ms: number;
  /** Expected frames that never came: a gap of n expected intervals missed n - 1. */
  missed_frames: number;
  /** Milliseconds of missed frames per second of motion (Apple's hitch ratio). */
  hitch_ms_per_s: number;
  /** The percentage of expected frames dropped in the worst window, and the 95th percentile of windows. */
  dropped_pct: { worst: number; p95: number };
}

export interface StepMetrics {
  step: number;
  label: string;
  anchor: AnchorKind;
  /** The anchor on the take's clock; every other time here counts from it. */
  anchor_ms: number;
  /**
   * How long the measured window ran: to the page's still, or else the settle and a still
   * window after it, or else the step's end.
   */
  window_ms: number;
  region: Box | null;
  /** Frames the camera kept in the window, and the repeats of them it pruned. */
  frames: number;
  repeats: number;
  /** Display changes from the first change to the settle, both included. */
  changes: number;
  first_change_ms: number | null;
  settle_ms: number | null;
  /**
   * Whether the still window after the settle passed, inside the step, with no frame that
   * differs from the final one, and no unexplained gap occurred in the transition.
   */
  settled: boolean;
  /**
   * Gaps longer than the still window between display changes before the page's still,
   * in milliseconds, with neither an input nor enough pruned repeats to account for
   * their expected frames. The camera cannot distinguish a pause from lost motion.
   */
  unexplained_gaps_ms: number[];
  page: PageTimes | null;
  /** Null when no run of two or more changes happened, or unexplained gaps make it incomplete. */
  pacing: Pacing | null;
  flashes: Flash[];
  blanks: Blank[];
  /** Frames that changed after the transition and by the step's end, such as a caret's blink. */
  later_changes: number;
}

/** One frame's change from the frame before it, over the whole frame. */
export interface TimelineEntry {
  t_ms: number;
  index: number | null;
  /**
   * Repeats pruned before this frame: its number less the highest number before it, less
   * one, and 0 when it is not above that.
   */
  repeats: number;
  /** The fraction of cells that changed; null for the first frame. */
  changed: number | null;
  /** The box that holds the changed cells, in CSS pixels. */
  box: Box | null;
}

export interface Analysis {
  steps: StepMetrics[];
  timeline: TimelineEntry[];
}

/** Cells in a half-open rectangle of the grid: columns x0..x1 and rows y0..y1. */
interface Area {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

interface Difference {
  cells: number;
  area: Area | null;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;
const round4 = (value: number): number => Math.round(value * 10_000) / 10_000;

/** Count the cells of `area` that differ between two frames by more than `delta`, and their bounds. */
function differ(
  a: Uint8Array,
  b: Uint8Array,
  width: number,
  area: Area,
  delta: number,
): Difference {
  let cells = 0;
  let x0 = area.x1;
  let y0 = area.y1;
  let x1 = area.x0;
  let y1 = area.y0;
  for (let y = area.y0; y < area.y1; y++) {
    const row = y * width;
    for (let x = area.x0; x < area.x1; x++) {
      const d = a[row + x]! - b[row + x]!;
      if (d > delta || d < -delta) {
        cells += 1;
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x + 1);
        y1 = Math.max(y1, y + 1);
      }
    }
  }
  return { cells, area: cells === 0 ? null : { x0, y0, x1, y1 } };
}

/** `area` cut into tiles of `side` cells, aligned to the grid's corner. */
function tilesOf(area: Area, side: number): Area[] {
  const tiles: Area[] = [];
  for (let y = Math.floor(area.y0 / side) * side; y < area.y1; y += side) {
    for (let x = Math.floor(area.x0 / side) * side; x < area.x1; x += side) {
      tiles.push({
        x0: Math.max(x, area.x0),
        y0: Math.max(y, area.y0),
        x1: Math.min(x + side, area.x1),
        y1: Math.min(y + side, area.y1),
      });
    }
  }
  return tiles;
}

/** The area that bounds every one of `areas`, of which there is at least one. */
function bounds(areas: readonly Area[]): Area {
  return {
    x0: Math.min(...areas.map((a) => a.x0)),
    y0: Math.min(...areas.map((a) => a.y0)),
    x1: Math.max(...areas.map((a) => a.x1)),
    y1: Math.max(...areas.map((a) => a.y1)),
  };
}

/** The commonest value of `area` and the fraction of its cells within `spread` of it. */
function modal(luma: Uint8Array, width: number, area: Area, spread: number): [number, number] {
  const counts = new Array<number>(256).fill(0);
  for (let y = area.y0; y < area.y1; y++) {
    const row = y * width;
    for (let x = area.x0; x < area.x1; x++) {
      counts[luma[row + x]!]! += 1;
    }
  }
  let mode = 0;
  for (let value = 1; value < 256; value++) {
    if (counts[value]! > counts[mode]!) {
      mode = value;
    }
  }
  let near = 0;
  for (let value = Math.max(0, mode - spread); value <= Math.min(255, mode + spread); value++) {
    near += counts[value]!;
  }
  const total = (area.x1 - area.x0) * (area.y1 - area.y0);
  return [mode, total === 0 ? 0 : near / total];
}

/** The 95th percentile by nearest rank. */
function p95(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(0.95 * sorted.length) - 1)] ?? 0;
}

/**
 * The percentage of expected frames dropped per window of `windowSlots` expected frames,
 * over the slots of every run end to end: the worst window and the 95th percentile.
 */
function droppedPercent(slots: readonly boolean[], windowSlots: number): Pacing['dropped_pct'] {
  if (slots.length <= windowSlots) {
    const dropped = slots.filter((slot) => !slot).length;
    const pct = round1((100 * dropped) / slots.length);
    return { worst: pct, p95: pct };
  }
  const windows: number[] = [];
  let dropped = slots.slice(0, windowSlots).filter((slot) => !slot).length;
  windows.push(dropped);
  for (let end = windowSlots; end < slots.length; end++) {
    dropped += (slots[end] ? 0 : 1) - (slots[end - windowSlots] ? 0 : 1);
    windows.push(dropped);
  }
  const pct = (count: number): number => round1((100 * count) / windowSlots);
  return { worst: pct(Math.max(...windows)), p95: pct(p95(windows)) };
}

/** Analyse a take's frames, step by step, with `parameters` (the defaults unless given). */
export function analyseFrames(
  sequence: FrameSequence,
  windows: readonly StepWindow[],
  parameters: MeasureParameters = DEFAULT_PARAMETERS,
): Analysis {
  const { width, height, cell_css: cell, frames } = sequence;
  for (const [i, frame] of frames.entries()) {
    if (frame.luma.length !== width * height) {
      throw new Error(
        `frame ${String(i)} has ${String(frame.luma.length)} cells, not ${String(width * height)}`,
      );
    }
    if (i > 0 && frame.t_ms < frames[i - 1]!.t_ms) {
      throw new Error(`frame ${String(i)} is earlier than the frame before it`);
    }
  }
  const whole: Area = { x0: 0, y0: 0, x1: width, y1: height };
  const toBox = (area: Area): Box => ({
    x: area.x0 * cell,
    y: area.y0 * cell,
    w: (area.x1 - area.x0) * cell,
    h: (area.y1 - area.y0) * cell,
  });
  const toArea = (box: Box | null): Area => {
    if (box === null) {
      return whole;
    }
    const clamp = (value: number, max: number): number => Math.min(max, Math.max(0, value));
    return {
      x0: clamp(Math.floor(box.x / cell), width),
      y0: clamp(Math.floor(box.y / cell), height),
      x1: clamp(Math.ceil((box.x + box.w) / cell), width),
      y1: clamp(Math.ceil((box.y + box.h) / cell), height),
    };
  };
  const {
    change_delta: delta,
    change_min_cells: minCells,
    noise_delta: noise,
    expected_interval_ms: interval,
    still_window_ms: still,
  } = parameters;
  // The highest camera number before each frame: a frame numbered below it came out of the
  // camera's order, and is no jump past the frames before it.
  const highest: (number | null)[] = [];
  let top: number | null = null;
  for (const frame of frames) {
    highest.push(top);
    if (frame.index !== null) {
      top = top === null ? frame.index : Math.max(top, frame.index);
    }
  }
  const repeatsBefore = (i: number): number => {
    const index = frames[i]?.index ?? null;
    const before = highest[i] ?? null;
    return index === null || before === null || index <= before ? 0 : index - before - 1;
  };

  const timeline = frames.map((frame, i): TimelineEntry => {
    const difference =
      i === 0 ? null : differ(frames[i - 1]!.luma, frame.luma, width, whole, delta);
    const changedArea = difference?.area ?? null;
    return {
      t_ms: round1(frame.t_ms),
      index: frame.index,
      repeats: repeatsBefore(i),
      changed: difference === null ? null : round4(difference.cells / (width * height)),
      box: changedArea === null ? null : toBox(changedArea),
    };
  });

  const steps = windows.map((window): StepMetrics => {
    const area = toArea(window.region);
    const since = (t: number): number => round1(t - window.anchor_ms);
    // Every frame drawn after the anchor and by the step's end, by its place in `frames`.
    const inStep: number[] = [];
    for (const [i, frame] of frames.entries()) {
      if (frame.t_ms > window.anchor_ms && frame.t_ms <= window.end_ms) {
        inStep.push(i);
      }
    }
    const differences = new Map<number, Difference>();
    for (const i of inStep) {
      if (i > 0) {
        differences.set(i, differ(frames[i - 1]!.luma, frames[i]!.luma, width, area, delta));
      }
    }
    const changed = inStep.filter((i) => (differences.get(i)?.cells ?? 0) >= minCells);
    const at = (i: number): number => frames[i]!.t_ms;
    /** Whether frames `a` and `b` differ in the step's area. */
    const apart = (a: number, b: number): boolean =>
      differ(frames[a]!.luma, frames[b]!.luma, width, area, delta).cells >= minCells;
    /** Whether frame `i` is a display change: it moved cells at all from the frame before. */
    const display = (i: number): boolean =>
      i > 0 && differ(frames[i - 1]!.luma, frames[i]!.luma, width, area, noise).cells >= minCells;
    /** Whether the step sent an input after frame `a` was drawn and before frame `b` was. */
    const inputBetween = (a: number, b: number): boolean =>
      window.inputs_ms.some((t) => t >= at(a) && t < at(b));

    // The baseline: the last frame drawn by the anchor, or else the step's first frame.
    const drawnBy = frames.findLastIndex((frame) => frame.t_ms <= window.anchor_ms);
    const baseline = drawnBy >= 0 ? drawnBy : inStep[0];
    const stillAt = window.page_still_at_ms;
    const inTransition = (i: number): boolean => stillAt === null || at(i) <= stillAt;
    // The first change, against the baseline; the final frame, the last before the page's
    // still when it said so, or else the last display change; and the settle, the first
    // frame from which every frame to the final one is within the change threshold of it.
    // A later change across an unexplained gap cannot prove an earlier end to the response.
    const unexplainedGaps: number[] = [];
    const missedIn = (gap: number): number => Math.max(0, Math.round(gap / interval) - 1);
    const span = ((): { first: number; final: number; settle: number } | null => {
      const first =
        baseline === undefined
          ? undefined
          : inStep.find((i) => i > baseline && inTransition(i) && apart(baseline, i));
      if (first === undefined) {
        return null;
      }
      let final = first;
      let previousChange = first;
      let repeatsSinceChange = 0;
      for (const i of inStep) {
        if (i <= first || !inTransition(i)) {
          continue;
        }
        repeatsSinceChange += repeatsBefore(i);
        const isDisplayChange = display(i);
        if (isDisplayChange) {
          const gap = at(i) - at(previousChange);
          if (
            gap > still &&
            !inputBetween(previousChange, i) &&
            repeatsSinceChange < missedIn(gap)
          ) {
            unexplainedGaps.push(round1(gap));
          }
          previousChange = i;
          repeatsSinceChange = 0;
        }
        if (stillAt !== null || isDisplayChange) {
          final = i;
        }
      }
      let settle = final;
      while (settle > first && !apart(settle - 1, final)) {
        settle -= 1;
      }
      return { first, final, settle };
    })();
    const settle = span?.settle ?? null;
    // The transition's display changes, from the first change to the settle.
    const transition =
      span === null
        ? []
        : inStep.filter(
            (i) => i === span.first || (i > span.first && i <= span.settle && display(i)),
          );
    const windowEnd = Math.min(
      window.end_ms,
      stillAt ?? (settle === null ? window.end_ms : at(settle) + still),
    );
    const measured = inStep.filter((i) => at(i) <= windowEnd);

    // Runs of display changes no more than the still window apart, with no input sent
    // between them; a run of two or more is motion.
    const runs: number[][] = [];
    for (const i of transition) {
      const run = runs.at(-1);
      const last = run?.at(-1);
      if (
        run !== undefined &&
        last !== undefined &&
        at(i) - at(last) <= still &&
        !inputBetween(last, i)
      ) {
        run.push(i);
      } else {
        runs.push([i]);
      }
    }
    const moving = runs.filter((run) => run.length > 1);
    let pacing: Pacing | null = null;
    if (moving.length > 0 && unexplainedGaps.length === 0) {
      const intervals = moving.flatMap((run) => run.slice(1).map((i, k) => at(i) - at(run[k]!)));
      const missed = intervals.reduce((sum, gap) => sum + missedIn(gap), 0);
      const motion = moving.reduce((sum, run) => sum + at(run.at(-1)!) - at(run[0]!), 0);
      const slots = intervals.flatMap((gap) => [
        ...new Array<boolean>(missedIn(gap)).fill(false),
        true,
      ]);
      pacing = {
        runs: moving.length,
        motion_ms: round1(motion),
        intervals_ms: intervals.map(round1),
        longest_stall_ms: round1(Math.max(0, ...intervals.filter((gap) => missedIn(gap) > 0))),
        missed_frames: missed,
        hitch_ms_per_s: motion === 0 ? 0 : round1((missed * interval) / (motion / 1000)),
        dropped_pct: droppedPercent(
          slots,
          Math.max(1, Math.round(parameters.drop_window_ms / interval)),
        ),
      };
    }

    // Blank frames: mostly one value, after a frame that is not, before one that is not.
    const blank = (i: number): [boolean, number] => {
      const [value, fraction] = modal(frames[i]!.luma, width, area, parameters.blank_spread);
      return [fraction >= parameters.blank_fraction, value];
    };
    const blanks: Blank[] = [];
    const blankFrames = new Set<number>();
    for (const k of measured) {
      const [isBlank, value] = blank(k);
      if (!isBlank || k === 0 || blank(k - 1)[0]) {
        continue;
      }
      let j = k + 1;
      while (j < frames.length && at(j) <= window.end_ms && blank(j)[0]) {
        j += 1;
      }
      if (j < frames.length && at(j) <= window.end_ms) {
        blanks.push({ at_ms: since(at(k)), shown_ms: round1(at(j) - at(k)), frames: j - k, value });
        for (let i = k; i < j; i++) {
          blankFrames.add(i);
        }
      }
    }

    // Flashes: a change that a frame within the flash window reverts, judged tile by tile
    // so that motion elsewhere in the frame cannot hide one. A flash holds still until it
    // reverts: a tile that changes again first is something moving through it, which also
    // leaves the tile as it was, and is dropped. So does a revert across a frame missed in
    // motion, since an object that jumps past a tile while frames are missing leaves the
    // tile as it was too; telling the two apart needs motion analysis. A blank frame is
    // reported as blank, not again as a flash.
    const flashes: Flash[] = [];
    const flashMs = parameters.flash_max_frames * interval;
    const missedInMotion = (i: number): boolean => {
      const gap = at(i) - at(i - 1);
      return gap <= still && missedIn(gap) > 0 && !inputBetween(i - 1, i);
    };
    for (const k of measured) {
      if ((differences.get(k)?.cells ?? 0) < minCells || blankFrames.has(k)) {
        continue;
      }
      const before = frames[k - 1]!.luma;
      const shown = frames[k]!.luma;
      let tiles = tilesOf(area, parameters.flash_tile_cells).flatMap((tile) => {
        const change = differ(before, shown, width, tile, delta);
        return change.area === null || change.cells < minCells
          ? []
          : [{ tile, cells: change.cells, area: change.area }];
      });
      for (
        let j = k + 1;
        tiles.length > 0 &&
        j < frames.length &&
        at(j) - at(k) <= flashMs &&
        at(j) <= window.end_ms &&
        !missedInMotion(k) &&
        !missedInMotion(j);
        j++
      ) {
        const reverted = tiles.filter(
          ({ tile, cells }) =>
            differ(before, frames[j]!.luma, width, tile, delta).cells <=
            parameters.flash_revert_fraction * cells,
        );
        if (reverted.reduce((sum, { cells }) => sum + cells, 0) >= minCells) {
          flashes.push({
            at_ms: since(at(k)),
            shown_ms: round1(at(j) - at(k)),
            frames: j - k,
            box: toBox(bounds(reverted.map(({ area: changedArea }) => changedArea))),
          });
          break;
        }
        const next = frames[j]!.luma;
        tiles = tiles.filter(
          ({ tile }) => differ(shown, next, width, tile, delta).cells < minCells,
        );
      }
    }

    // Confirmed when no frame differs from the final one within the still window after it.
    const after =
      span === null ? undefined : inStep.find((i) => i > span.settle && apart(i, span.final));
    return {
      step: window.step,
      label: window.label,
      anchor: window.anchor,
      anchor_ms: round1(window.anchor_ms),
      window_ms: round1(windowEnd - window.anchor_ms),
      region: window.region,
      frames: measured.length,
      repeats: measured.reduce((sum, i) => sum + repeatsBefore(i), 0),
      changes: transition.length,
      first_change_ms: span === null ? null : since(at(span.first)),
      settle_ms: settle === null ? null : since(at(settle)),
      settled:
        settle !== null &&
        unexplainedGaps.length === 0 &&
        (after === undefined
          ? at(settle) + still <= window.end_ms
          : at(after) - at(settle) > still),
      unexplained_gaps_ms: unexplainedGaps,
      page: window.page,
      pacing,
      flashes,
      blanks,
      later_changes: changed.filter((i) =>
        span === null ? stillAt === null || at(i) > stillAt : i > span.final,
      ).length,
    };
  });
  return { steps, timeline };
}
