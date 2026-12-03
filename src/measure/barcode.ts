/**
 * Read what a captured frame of the calibration stage (`stage/calibrate.html`) says about
 * itself: the frame id and rAF time in its two barcode rows, the index of its colour bar's
 * colour, and the state of its input marker. The page's `<head>` comment is the encoding
 * spec, and its constants (`window.vidtkCalibration.constants`, saved with each take's
 * snapshot) are this module's input, so nothing here restates a position or a colour.
 *
 * A frame is read in CSS pixels at `scale` image pixels a CSS pixel. A barcode cell is
 * sampled over the middle half of its width, in its upper and lower quarters separately
 * (y from a quarter to a half, and from a half to three quarters, of its height), away
 * from JPEG ringing at its edges. Each half reads 1 when its mean luma is at least
 * `ONE_MIN_LUMA`, 0 when at most `ZERO_MAX_LUMA`, and nothing in between; the halves must
 * agree. A row reads only when every cell does, both guards match, and the CRC-8 of its
 * data holds. A frame blended from two (consecutive ids differ in one Gray-coded cell and
 * in their CRC cells) leaves a grey cell, and a tear through a row splits a cell's halves,
 * so neither is ever misread as a third id.
 *
 * The colour bar is read at `BAR_PATCHES` patches spaced down its height, each the
 * nearest of the page's colours within `BAR_MAX_DISTANCE`; all must agree, so a torn or
 * partial frame (two colours down the bar) reads as split.
 *
 * Pure: it reads pixels it is given and runs nothing.
 */

import { z } from 'zod';

/** An image as packed RGB, three bytes a pixel, row by row. */
export interface RgbImage {
  width: number;
  height: number;
  data: Uint8Array;
}

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
const Row = z.object({ y: z.number(), bits: z.number().int().min(1).max(31) });

/** The page's constants this module reads, as `vidtkCalibration.constants` holds them. */
export const CalibrationConstantsSchema = z.looseObject({
  version: z.literal(1),
  bar: z.looseObject({ w: z.number().positive(), colours: z.array(z.string()).min(2) }),
  barcode: z.looseObject({
    cell: z.number().positive(),
    x: z.number(),
    startGuard: z.array(z.union([z.literal(0), z.literal(1)])).min(1),
    endGuard: z.array(z.union([z.literal(0), z.literal(1)])).min(1),
    checkBits: z.literal(8),
    crcPolynomial: z.number().int(),
    rows: z.looseObject({
      frame: Row,
      time: Row.extend({ unitMs: z.number().positive() }),
    }),
  }),
  marker: Rect.extend({
    idle: z.string(),
    pointer: z.string(),
    key: z.string(),
    frames: z.number().int().positive(),
  }),
  lanes: z.looseObject({
    rows: z.array(z.looseObject({ name: z.string(), pxPerFrame: z.number() })),
  }),
  shift: z.looseObject({ dx: z.number(), block: z.object({ w: z.number(), h: z.number() }) }),
  hitchEnd: z.number(),
});
export type CalibrationConstants = z.infer<typeof CalibrationConstantsSchema>;

/**
 * A barcode half reads 1 at this mean luma or more. With `ZERO_MAX_LUMA`, the thresholds
 * leave 64 levels of grey between them for a blend or a tear to land in. Every JPEG q90
 * frame of headless Chrome 152's screencast decoded with its worst half at least 92.7
 * levels past its threshold, at 2, 1, 0.5, and 0.25 image pixels a CSS pixel (the page's
 * measurement, stage/calibrate.html `barcode.cell`).
 */
export const ONE_MIN_LUMA = 160;
/** A barcode half reads 0 at this mean luma or less; see `ONE_MIN_LUMA`. */
export const ZERO_MAX_LUMA = 96;

/**
 * A colour-bar patch reads as the nearest page colour within this RGB distance. The
 * page's colours are at least 109 apart (221 between consecutive ones), so 60 can match
 * at most one; the worst patch of the same JPEG q90 frames was 1.4 from its colour.
 */
export const BAR_MAX_DISTANCE = 60;

/**
 * Patches read down the colour bar, evenly spaced; all must agree. Eight, 102.5 CSS px
 * apart down an 820 px viewport: a frame torn anywhere from inside the frame row's read
 * cells (y 13) to the last patch (y 772) splits the bar or sets a barcode row against it,
 * so it reads as unreadable (tests/calibrate.test.ts tears a frame at every analysis row).
 * A tear in the 47 px below the last patch, the panel's lower part, reads as the frame
 * above it; more patches would narrow that band, by half for each doubling. No frame of
 * the six Chrome runs profiled (docs/project/research/research-2026-12-02-capture-calibration.md)
 * was torn.
 */
export const BAR_PATCHES = 8;

/**
 * CSS pixels a bar patch covers: the bar's middle half across, this tall, so a patch is 4
 * by 2 image pixels at `ANALYSIS_SCALE` (src/measure/calibration.ts). Patches 4, 8, and 16
 * CSS px tall all read within 1.4 of their colour over the 2,613 frames of the first runs
 * of the two Chrome profiles; 8 averages twice the pixels of 4 for a camera noisier than
 * Chrome's JPEG q90, and keeps a patch a twelfth of the gap between two.
 */
export const BAR_PATCH_CSS_PX = 8;

/**
 * CSS pixels kept clear of the marker's edges when its colour is read: two image pixels
 * at `ANALYSIS_SCALE`, so the mean takes no pixel the black band beside the marker blends
 * into when a frame is scaled or rings at the edge. Over the same 2,613 frames every inset
 * from 0 to 12 read within 1.4 of the marker's colour; the inset is for a camera whose
 * frame lands a pixel off, and leaves 10 by 8 pixels to average.
 */
export const MARKER_INSET_CSS_PX = 8;

/** The marker reads as the nearest of its three colours within this distance. */
export const MARKER_MAX_DISTANCE = BAR_MAX_DISTANCE;

/** Why a row, the bar, or the marker could not be read. */
export type Unreadable =
  | 'grey cell'
  | 'split cell'
  | 'start guard'
  | 'end guard'
  | 'crc'
  | 'outside'
  | 'blend'
  | 'split bar';

export type RowRead =
  | { ok: true; value: number; margin: number }
  | { ok: false; why: Unreadable; margin: number | null };

export type BarRead =
  | { ok: true; index: number; distance: number }
  | { ok: false; why: 'blend' | 'split bar' | 'outside'; distance: number | null };

export type MarkerState = 'idle' | 'pointer' | 'key';

/** Everything one frame says about itself; a null field could not be read. */
export interface FrameRead {
  frame: RowRead;
  time: RowRead;
  bar: BarRead;
  marker: MarkerState | null;
}

/** Luma from RGB, BT.601. */
export const luma = (r: number, g: number, b: number): number => 0.299 * r + 0.587 * g + 0.114 * b;

/** `#rrggbb` as three bytes. */
export function hexRgb(hex: string): [number, number, number] {
  const match = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (match === null) {
    throw new Error(`not a #rrggbb colour: ${hex}`);
  }
  return [parseInt(match[1]!, 16), parseInt(match[2]!, 16), parseInt(match[3]!, 16)];
}

/**
 * The mean RGB of the image's pixels in a rectangle given in CSS pixels, or null when it
 * holds no whole pixel or leaves the image.
 */
export function meanRgb(
  image: RgbImage,
  scale: number,
  x: number,
  y: number,
  w: number,
  h: number,
): [number, number, number] | null {
  const x0 = Math.round(x * scale);
  const y0 = Math.round(y * scale);
  const x1 = Math.round((x + w) * scale);
  const y1 = Math.round((y + h) * scale);
  if (x0 < 0 || y0 < 0 || x1 > image.width || y1 > image.height || x1 <= x0 || y1 <= y0) {
    return null;
  }
  let r = 0;
  let g = 0;
  let b = 0;
  for (let row = y0; row < y1; row++) {
    let at = (row * image.width + x0) * 3;
    for (let col = x0; col < x1; col++) {
      r += image.data[at]!;
      g += image.data[at + 1]!;
      b += image.data[at + 2]!;
      at += 3;
    }
  }
  const n = (x1 - x0) * (y1 - y0);
  return [r / n, g / n, b / n];
}

/** CRC-8 of `bits` in order: polynomial `poly`, initial 0, no reflection, no final xor. */
export function crc8(bits: readonly number[], poly: number): number {
  let crc = 0;
  for (const bit of bits) {
    const feedback = ((crc >> 7) & 1) ^ bit;
    crc = (crc << 1) & 0xff;
    if (feedback !== 0) {
      crc ^= poly;
    }
  }
  return crc;
}

/** The value whose Gray code is `gray`. */
export function fromGray(gray: number): number {
  let value = gray;
  for (let shift = gray >>> 1; shift !== 0; shift >>>= 1) {
    value ^= shift;
  }
  return value >>> 0;
}

/** A row's cells for `value`, as the page draws them: guards, Gray-coded data, CRC-8. */
export function rowCells(
  value: number,
  bits: number,
  barcode: CalibrationConstants['barcode'],
): number[] {
  const v = value % 2 ** bits;
  const gray = (v ^ (v >>> 1)) >>> 0;
  const data: number[] = [];
  for (let i = bits - 1; i >= 0; i--) {
    data.push(Math.floor(gray / 2 ** i) % 2);
  }
  const crc = crc8(data, barcode.crcPolynomial);
  const check: number[] = [];
  for (let i = barcode.checkBits - 1; i >= 0; i--) {
    check.push((crc >>> i) & 1);
  }
  return [...barcode.startGuard, ...data, ...check, ...barcode.endGuard];
}

/** Read one barcode row of `constants` from `image` at `scale` image pixels a CSS pixel. */
export function readRow(
  image: RgbImage,
  scale: number,
  constants: CalibrationConstants,
  row: { y: number; bits: number },
): RowRead {
  const { barcode } = constants;
  const c = barcode.cell;
  const count = barcode.startGuard.length + row.bits + barcode.checkBits + barcode.endGuard.length;
  const cells: number[] = [];
  let margin = Number.POSITIVE_INFINITY;
  let failed: Unreadable | null = null;
  for (let i = 0; i < count; i++) {
    const x = barcode.x + i * c + c / 4;
    const halves = [row.y + c / 4, row.y + c / 2].map((y) =>
      meanRgb(image, scale, x, y, c / 2, c / 4),
    );
    if (halves.some((half) => half === null)) {
      return { ok: false, why: 'outside', margin: null };
    }
    const bits = halves.map((half) => {
      const value = luma(...half!);
      margin = Math.min(margin, value >= 128 ? value - ONE_MIN_LUMA : ZERO_MAX_LUMA - value);
      return value >= ONE_MIN_LUMA ? 1 : value <= ZERO_MAX_LUMA ? 0 : null;
    });
    if (bits[0] === null || bits[1] === null) {
      failed ??= 'grey cell';
    } else if (bits[0] !== bits[1]) {
      failed ??= 'split cell';
    }
    cells.push(bits[0] ?? 0);
  }
  if (failed !== null) {
    return { ok: false, why: failed, margin };
  }
  const start = barcode.startGuard.length;
  const end = count - barcode.endGuard.length;
  if (barcode.startGuard.some((bit, i) => cells[i] !== bit)) {
    return { ok: false, why: 'start guard', margin };
  }
  if (barcode.endGuard.some((bit, i) => cells[end + i] !== bit)) {
    return { ok: false, why: 'end guard', margin };
  }
  const data = cells.slice(start, start + row.bits);
  const check = cells.slice(start + row.bits, end).reduce((acc, bit) => acc * 2 + bit, 0);
  if (crc8(data, barcode.crcPolynomial) !== check) {
    return { ok: false, why: 'crc', margin };
  }
  return { ok: true, value: fromGray(data.reduce((acc, bit) => acc * 2 + bit, 0)), margin };
}

/** The nearest of `palette` to `rgb`, and its distance. */
function nearest(
  rgb: readonly number[],
  palette: readonly (readonly number[])[],
): { index: number; distance: number } {
  let index = -1;
  let distance = Number.POSITIVE_INFINITY;
  palette.forEach((colour, i) => {
    const d = Math.hypot(colour[0]! - rgb[0]!, colour[1]! - rgb[1]!, colour[2]! - rgb[2]!);
    if (d < distance) {
      distance = d;
      index = i;
    }
  });
  return { index, distance };
}

/** Read the colour bar, `viewportHeight` CSS pixels tall. */
export function readBar(
  image: RgbImage,
  scale: number,
  constants: CalibrationConstants,
  viewportHeight: number,
): BarRead {
  const palette = constants.bar.colours.map(hexRgb);
  const w = constants.bar.w;
  const read: (number | null)[] = [];
  let worst = 0;
  for (let j = 0; j < BAR_PATCHES; j++) {
    const yc = ((j + 0.5) * viewportHeight) / BAR_PATCHES;
    const mean = meanRgb(image, scale, w / 4, yc - BAR_PATCH_CSS_PX / 2, w / 2, BAR_PATCH_CSS_PX);
    if (mean === null) {
      return { ok: false, why: 'outside', distance: null };
    }
    const { index, distance } = nearest(mean, palette);
    worst = Math.max(worst, distance);
    read.push(distance <= BAR_MAX_DISTANCE ? index : null);
  }
  if (read.some((index) => index === null)) {
    return { ok: false, why: 'blend', distance: worst };
  }
  if (new Set(read).size > 1) {
    return { ok: false, why: 'split bar', distance: worst };
  }
  return { ok: true, index: read[0]!, distance: worst };
}

/** Read the input marker's state, or null when it is none of its colours. */
export function readMarker(
  image: RgbImage,
  scale: number,
  constants: CalibrationConstants,
): MarkerState | null {
  const { marker } = constants;
  const inset = MARKER_INSET_CSS_PX;
  const mean = meanRgb(
    image,
    scale,
    marker.x + inset,
    marker.y + inset,
    marker.w - 2 * inset,
    marker.h - 2 * inset,
  );
  if (mean === null) {
    return null;
  }
  const states: MarkerState[] = ['idle', 'pointer', 'key'];
  const { index, distance } = nearest(
    mean,
    states.map((state) => hexRgb(marker[state])),
  );
  return distance <= MARKER_MAX_DISTANCE ? states[index]! : null;
}

/** Read everything a frame says about itself. */
export function readFrame(
  image: RgbImage,
  scale: number,
  constants: CalibrationConstants,
  viewportHeight: number,
): FrameRead {
  return {
    frame: readRow(image, scale, constants, constants.barcode.rows.frame),
    time: readRow(image, scale, constants, constants.barcode.rows.time),
    bar: readBar(image, scale, constants, viewportHeight),
    marker: readMarker(image, scale, constants),
  };
}
