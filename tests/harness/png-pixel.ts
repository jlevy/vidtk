/**
 * The first pixel of a PNG, which is all a 1×1 screenshot holds. Every PNG row filter
 * leaves the first pixel of the first row as it is (its left and upper neighbours are
 * zero), so no unfiltering is needed.
 */

import { inflateSync } from 'node:zlib';

/** The RGB of the PNG's first pixel; 8-bit RGB or RGBA only. */
export function firstPixel(png: Buffer): [number, number, number] {
  let at = 8;
  let colorType = -1;
  let bitDepth = -1;
  const data: Buffer[] = [];
  while (at + 8 <= png.length) {
    const length = png.readUInt32BE(at);
    const type = png.toString('latin1', at + 4, at + 8);
    const chunk = png.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      bitDepth = chunk[8] ?? -1;
      colorType = chunk[9] ?? -1;
    } else if (type === 'IDAT') {
      data.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    at += 12 + length;
  }
  if (bitDepth !== 8 || (colorType !== 2 && colorType !== 6)) {
    throw new Error(`a PNG of bit depth ${bitDepth} and colour type ${colorType}`);
  }
  const raw = inflateSync(Buffer.concat(data));
  return [raw[1] ?? 0, raw[2] ?? 0, raw[3] ?? 0];
}
