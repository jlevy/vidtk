/**
 * A take's frames as RGB at a chosen size, one at a time, for an analysis that reads
 * colour (the calibration stage's barcode and colour bar, src/measure/barcode.ts) and
 * keeps only what it reads from each: one ffmpeg pass over the files in order, each scaled
 * by area averaging and streamed as raw bytes, so a take of any length holds one frame at
 * a time.
 *
 * Frames that are PNGs already at the chosen size are read here instead, with no ffmpeg:
 * that is how the calibration fixture (`tests/fixtures/calibration/`) is stored, so its
 * golden session runs where ffmpeg is not installed.
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { inflateSync } from 'node:zlib';
import { spawn } from '../core/commands.js';
import { imageSize } from '../core/frames.js';
import { writeFileAtomic } from '../core/fsutil.js';
import { findProgram } from '../core/tools.js';
import type { RgbImage } from './barcode.js';

const PNG_SIGNATURE = 0x89504e47;

/** The Paeth predictor of the PNG specification. */
function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** Decode a non-interlaced 8-bit RGB or RGBA PNG to RGB. */
export function readPng(png: Uint8Array): RgbImage {
  const bytes = Buffer.from(png.buffer, png.byteOffset, png.byteLength);
  if (bytes.length < 8 || bytes.readUInt32BE(0) !== PNG_SIGNATURE) {
    throw new Error('not a PNG');
  }
  let at = 8;
  let width = 0;
  let height = 0;
  let channels = 0;
  const data: Buffer[] = [];
  while (at + 8 <= bytes.length) {
    const length = bytes.readUInt32BE(at);
    const type = bytes.toString('latin1', at + 4, at + 8);
    const chunk = bytes.subarray(at + 8, at + 8 + length);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      const [depth, colour, , , interlace] = [chunk[8], chunk[9], chunk[10], chunk[11], chunk[12]];
      if (depth !== 8 || (colour !== 2 && colour !== 6) || interlace !== 0) {
        throw new Error(
          `a PNG of bit depth ${String(depth)}, colour type ${String(colour)}, interlace ${String(interlace)}; only 8-bit RGB or RGBA, not interlaced`,
        );
      }
      channels = colour === 2 ? 3 : 4;
    } else if (type === 'IDAT') {
      data.push(chunk);
    } else if (type === 'IEND') {
      break;
    }
    at += 12 + length;
  }
  const raw = inflateSync(Buffer.concat(data));
  const stride = width * channels;
  if (raw.length !== height * (stride + 1)) {
    throw new Error(
      `a PNG whose image data is ${String(raw.length)} bytes, not ${String(height * (stride + 1))}`,
    );
  }
  const pixels = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const value = raw[line + x]!;
      const left = x >= channels ? pixels[y * stride + x - channels]! : 0;
      const up = y > 0 ? pixels[(y - 1) * stride + x]! : 0;
      const corner = x >= channels && y > 0 ? pixels[(y - 1) * stride + x - channels]! : 0;
      const predicted =
        filter === 0
          ? 0
          : filter === 1
            ? left
            : filter === 2
              ? up
              : filter === 3
                ? Math.floor((left + up) / 2)
                : filter === 4
                  ? paeth(left, up, corner)
                  : Number.NaN;
      if (Number.isNaN(predicted)) {
        throw new Error(`a PNG row with filter ${String(filter)}`);
      }
      pixels[y * stride + x] = (value + predicted) & 0xff;
    }
  }
  if (channels === 3) {
    return { width, height, data: pixels };
  }
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0; i < width * height; i++) {
    rgb[i * 3] = pixels[i * 4]!;
    rgb[i * 3 + 1] = pixels[i * 4 + 1]!;
    rgb[i * 3 + 2] = pixels[i * 4 + 2]!;
  }
  return { width, height, data: rgb };
}

/**
 * How long one ffmpeg pass over a take's frames may run: 10 minutes, past the 2 to 6
 * seconds a calibration take of 1,300 frames at 2400 by 1640 took on an M-series Mac.
 */
export const RGB_DECODE_BOUND_MS = 600_000;

/**
 * Read each of `files` (under `dir`) as RGB at `size`, calling `each` with the image and
 * its place in `files`. The image's bytes are reused for the next frame: copy what is kept.
 */
export async function eachRgbFrame(
  dir: string,
  files: readonly string[],
  size: { width: number; height: number },
  each: (image: RgbImage, index: number) => void,
): Promise<void> {
  const paths = files.map((file) => resolve(dir, file));
  const first = paths[0];
  if (first === undefined) {
    return;
  }
  const atSize = paths.every((path) => path.endsWith('.png'))
    ? (() => {
        const { width, height } = imageSize(readFileSync(first));
        return width === size.width && height === size.height;
      })()
    : false;
  if (atSize) {
    paths.forEach((path, index) => {
      const image = readPng(readFileSync(path));
      if (image.width !== size.width || image.height !== size.height) {
        throw new Error(
          `${path} is ${String(image.width)}x${String(image.height)}, not the analysis size`,
        );
      }
      each(image, index);
    });
    return;
  }
  const scratch = mkdtempSync(join(tmpdir(), 'vidtk-rgb-'));
  const list = join(scratch, 'frames.txt');
  writeFileAtomic(list, paths.map((path) => `file '${path.replaceAll("'", "'\\''")}'\n`).join(''));
  const bytes = size.width * size.height * 3;
  const child = spawn(
    findProgram('ffmpeg'),
    [
      ...['-v', 'error', '-f', 'concat', '-safe', '0', '-i', list, '-map', '0:v'],
      // Every file is one frame (src/measure/decode.ts says why).
      ...['-fps_mode', 'passthrough'],
      ...['-vf', `scale=${String(size.width)}:${String(size.height)}:flags=area`],
      ...['-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'],
    ],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const bound = setTimeout(() => child.kill('SIGKILL'), RGB_DECODE_BOUND_MS);
  let stderr = '';
  child.stderr.on('data', (chunk: Buffer) => {
    stderr = `${stderr}${chunk.toString()}`.slice(-2000);
  });
  const frame = new Uint8Array(bytes);
  let filled = 0;
  let index = 0;
  // Set inside the stream's callback, so held in an object the compiler does not narrow.
  const read: { failure: Error | null } = { failure: null };
  child.stdout.on('data', (chunk: Buffer) => {
    let at = 0;
    while (at < chunk.length && read.failure === null) {
      const take = Math.min(bytes - filled, chunk.length - at);
      frame.set(chunk.subarray(at, at + take), filled);
      filled += take;
      at += take;
      if (filled === bytes) {
        try {
          each({ ...size, data: frame }, index);
        } catch (error) {
          read.failure =
            error instanceof Error ? error : new Error('reading a frame failed', { cause: error });
          child.kill('SIGKILL');
        }
        index += 1;
        filled = 0;
      }
    }
  });
  const ended = await new Promise<{ status: number | null; error?: Error }>((done) => {
    child.once('error', (error) => {
      done({ status: null, error });
    });
    child.once('close', (status) => {
      done({ status });
    });
  });
  clearTimeout(bound);
  try {
    if (read.failure !== null) {
      throw read.failure;
    }
    if (ended.status !== 0) {
      throw new Error(
        `ffmpeg could not decode the frames: ${ended.error?.message ?? (stderr.trim() || `it exited ${String(ended.status)}`)}`,
      );
    }
    if (index !== files.length || filled !== 0) {
      throw new Error(`ffmpeg decoded ${String(index)} of ${String(files.length)} frames`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
