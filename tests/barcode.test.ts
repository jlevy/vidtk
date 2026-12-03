/**
 * The calibration stage's frame decoder (src/measure/barcode.ts) on synthetic frames
 * painted from the page's own constants (the committed fixture's page record): a clean frame
 * reads, and a torn frame, a blend of two frames, a wrong CRC, and a wrong guard never
 * read as a third id.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import {
  type CalibrationConstants,
  CalibrationConstantsSchema,
  crc8,
  fromGray,
  hexRgb,
  readBar,
  readFrame,
  readRow,
  type RgbImage,
  rowCells,
} from '../src/measure/barcode.js';
import { ANALYSIS_SCALE } from '../src/measure/calibration.js';

const FIXTURE = join(
  import.meta.dirname,
  'fixtures',
  'calibration',
  'run-1.take',
  'page-record.json',
);
const snapshot = JSON.parse(readFileSync(FIXTURE, 'utf8')) as {
  constants: unknown;
  geometry: { viewport: { w: number; h: number } };
};
const constants: CalibrationConstants = CalibrationConstantsSchema.parse(snapshot.constants);
const { w: WIDTH, h: HEIGHT } = snapshot.geometry.viewport;
const SCALE = ANALYSIS_SCALE;
const WHITE: [number, number, number] = [255, 255, 255];
const BLACK: [number, number, number] = [0, 0, 0];
const PAPER: [number, number, number] = [128, 128, 128];

/** A blank frame at the analysis size. */
function blank(): RgbImage {
  const width = Math.round(WIDTH * SCALE);
  const height = Math.round(HEIGHT * SCALE);
  const data = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    data.set(PAPER, i * 3);
  }
  return { width, height, data };
}

/** Fill a rectangle given in CSS pixels. */
function fill(
  image: RgbImage,
  x: number,
  y: number,
  w: number,
  h: number,
  rgb: readonly number[],
): void {
  for (let row = Math.round(y * SCALE); row < Math.round((y + h) * SCALE); row++) {
    for (let col = Math.round(x * SCALE); col < Math.round((x + w) * SCALE); col++) {
      image.data.set(rgb, (row * image.width + col) * 3);
    }
  }
}

/** Paint a row's cells as the page draws them: 1 white, 0 black. */
function paintRow(image: RgbImage, y: number, cells: readonly number[]): void {
  const c = constants.barcode.cell;
  cells.forEach((bit, i) => {
    fill(image, constants.barcode.x + i * c, y, c, c, bit === 1 ? WHITE : BLACK);
  });
}

/** A frame as the page draws frame `id` at `timeUnits` of the time row's unit. */
function frame(id: number, timeUnits: number): RgbImage {
  const image = blank();
  const { rows } = constants.barcode;
  paintRow(image, rows.frame.y, rowCells(id, rows.frame.bits, constants.barcode));
  paintRow(image, rows.time.y, rowCells(timeUnits, rows.time.bits, constants.barcode));
  const colour = constants.bar.colours[id % constants.bar.colours.length]!;
  fill(image, 0, 0, constants.bar.w, HEIGHT, hexRgb(colour));
  const { marker } = constants;
  fill(image, marker.x, marker.y, marker.w, marker.h, hexRgb(marker.idle));
  return image;
}

/** `a` above CSS row `y`, `b` from it down: a frame torn where the camera's copy switched. */
function torn(a: RgbImage, b: RgbImage, y: number): RgbImage {
  const at = Math.round(y * SCALE) * a.width * 3;
  const data = new Uint8Array(a.data);
  data.set(b.data.subarray(at), at);
  return { ...a, data };
}

/** The mean of two frames: what a camera blending consecutive frames delivers. */
function blend(a: RgbImage, b: RgbImage): RgbImage {
  return { ...a, data: a.data.map((value, i) => Math.round((value + b.data[i]!) / 2)) };
}

describe('calibration barcode', () => {
  const { rows } = constants.barcode;

  it('encodes as the page does: Gray code and CRC-8 over the data cells', () => {
    for (const value of [0, 1, 2, 1000, 2 ** rows.frame.bits - 1]) {
      const cells = rowCells(value, rows.frame.bits, constants.barcode);
      const start = constants.barcode.startGuard.length;
      const data = cells.slice(start, start + rows.frame.bits);
      const check = cells.slice(start + rows.frame.bits, start + rows.frame.bits + 8);
      assert.equal(fromGray(data.reduce((acc, bit) => acc * 2 + bit, 0)), value);
      assert.equal(
        check.reduce((acc, bit) => acc * 2 + bit, 0),
        crc8(data, constants.barcode.crcPolynomial),
      );
    }
    // Consecutive ids differ in one data cell, so a blend of two greys one cell, not many.
    const a = rowCells(1234, rows.frame.bits, constants.barcode).slice(
      0,
      -8 - constants.barcode.endGuard.length,
    );
    const b = rowCells(1235, rows.frame.bits, constants.barcode).slice(
      0,
      -8 - constants.barcode.endGuard.length,
    );
    assert.equal(a.filter((bit, i) => bit !== b[i]).length, 1);
  });

  it('reads a clean frame: its id, its time, its colour, and its marker', () => {
    const read = readFrame(frame(1234, 56_789), SCALE, constants, HEIGHT);
    assert.deepEqual(read.frame.ok && read.frame.value, 1234);
    assert.deepEqual(read.time.ok && read.time.value, 56_789);
    assert.deepEqual(read.bar.ok && read.bar.index, 1234 % constants.bar.colours.length);
    assert.equal(read.marker, 'idle');
    // Pure black and white sit 96 levels past each threshold.
    assert.ok(read.frame.margin !== null && read.frame.margin >= 95);
  });

  it('refuses a frame torn through its rows, and never reads a third id', () => {
    const y = rows.frame.y + constants.barcode.cell / 2;
    const read = readFrame(torn(frame(1234, 100), frame(1235, 117), y), SCALE, constants, HEIGHT);
    assert.equal(!read.frame.ok && read.frame.why, 'split cell');
    // Every bar patch is below this tear, so the bar reads the second frame's colour alone.
    assert.equal(read.bar.ok && read.bar.index, 1235 % constants.bar.colours.length);
    // Torn halfway down, the bar shows both frames' colours and reads as split.
    const halfway = readFrame(
      torn(frame(1234, 100), frame(1235, 117), HEIGHT / 2),
      SCALE,
      constants,
      HEIGHT,
    );
    assert.equal(!halfway.bar.ok && halfway.bar.why, 'split bar');
  });

  it('refuses a blend of two frames: the cells they differ in read grey', () => {
    const read = readFrame(blend(frame(1234, 100), frame(1235, 117)), SCALE, constants, HEIGHT);
    assert.equal(!read.frame.ok && read.frame.why, 'grey cell');
    assert.equal(!read.time.ok && read.time.why, 'grey cell');
    assert.equal(!read.bar.ok && read.bar.why, 'blend');
  });

  it('refuses a row whose CRC does not hold, or whose guard is wrong', () => {
    const image = blank();
    const cells = rowCells(1234, rows.frame.bits, constants.barcode);
    const crcAt = cells.length - constants.barcode.endGuard.length - 1;
    paintRow(
      image,
      rows.frame.y,
      cells.map((bit, i) => (i === crcAt ? 1 - bit : bit)),
    );
    assert.equal(readRow(image, SCALE, constants, rows.frame).ok, false);
    const read = readRow(image, SCALE, constants, rows.frame);
    assert.equal(!read.ok && read.why, 'crc');
    paintRow(
      image,
      rows.frame.y,
      cells.map((bit, i) => (i === 0 ? 1 - bit : bit)),
    );
    const guard = readRow(image, SCALE, constants, rows.frame);
    assert.equal(!guard.ok && guard.why, 'start guard');
  });

  it('reads the colour bar only when every patch agrees', () => {
    const image = frame(3, 0);
    assert.equal(readBar(image, SCALE, constants, HEIGHT).ok, true);
    fill(image, 0, HEIGHT / 2, constants.bar.w, HEIGHT / 2, hexRgb(constants.bar.colours[4]!));
    const read = readBar(image, SCALE, constants, HEIGHT);
    assert.equal(!read.ok && read.why, 'split bar');
  });
});
