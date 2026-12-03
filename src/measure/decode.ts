/**
 * Decode a take's kept frames to the analysis core's input (src/measure/analyse.ts): one
 * ffmpeg pass over the files in the track's order, each scaled down by area averaging to
 * a grid of cells and converted to luma, read back as raw bytes.
 *
 * Only kept frames are on disk and in the track: the take deleted each repeat of the
 * frame before it (`pruneRepeatedFrames`, src/core/frames.ts) and kept the camera's
 * number for each frame it kept, so a jump in those numbers is where repeats were. The
 * frames decode in the track's order and keep its times, so a pruned repeat leaves the
 * frame before it showing until the next kept frame, which is what the display showed.
 */

import { closeSync, lstatSync, mkdtempSync, openSync, readSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from '../core/commands.js';
import { DECODE_BOUND_MS } from '../core/frames.js';
import { writeFileAtomic } from '../core/fsutil.js';
import { findProgram } from '../core/tools.js';
import type { FrameSequence } from './analyse.js';

/**
 * CSS pixels a cell's side covers. At 4, a 1 px caret still moves its cells by 33 to 63
 * levels (`tests/fixtures/same-frames-gui/take`, JPEG at quality 90), while the
 * averaging brings JPEG ringing beside a change down to 1 or 2 levels; at full resolution
 * the same caret's ringing reached 16. It also decodes a sixteenth of the pixels.
 */
export const CELL_CSS_PX = 4;

/**
 * The most decoded bytes a take's frames may come to. They are decoded together, a byte a
 * cell, and `spawnSync` holds ffmpeg's output twice at its peak, as the chunks it read and
 * the Buffer it joins them into: reading 128 MiB through it raised the peak resident size
 * by 289 MiB, and 256 MiB by 578 MiB (Node 24 on macOS, `head -c` of /dev/zero). A 150 s
 * take that changed 60 times a second in a 1200×820 CSS px window would need 553 MB at 4
 * CSS px a cell and 139 MB at 8, so a take past this bound is measured at double the cell
 * size, and again, until it fits; `grid.cell_css` in the metrics records the size used.
 * At a larger cell the flash tiles keep their size in CSS px (`parametersForCell`,
 * src/measure/take.ts), while `CHANGE_DELTA` and `CHANGE_MIN_CELLS` stay as measured at 4
 * CSS px a cell (src/measure/analyse.ts says what that misses).
 */
export const MAX_DECODED_BYTES = 128 * 1024 * 1024;

/**
 * Room for what ffmpeg says on stderr, beyond the decoded bytes: Node's `spawnSync`
 * counts both streams against one `maxBuffer` and stops the program with ENOBUFS at the
 * first byte over (Node 24, `sh -c` writing 100 bytes to stdout and 5 to stderr under a
 * bound of 101). A bound of exactly the decoded bytes failed every PNG take: ffmpeg's
 * concat demuxer gives each PNG (`png_pipe`) no duration, so every frame after the first
 * drew a "non monotonically increasing dts" line, 4680 bytes over 42 frames of
 * `tests/fixtures/calibration/run-1.take` (ffmpeg 7.1.1). Each file now has a duration in
 * the list, which silences those lines and leaves the decoded bytes as they were, so
 * stderr holds only errors; 64 KiB holds hundreds of them, more than `said` can use.
 */
export const DECODE_STDERR_BYTES = 64 * 1024;

/** A frame to decode: its file under the take's `frames/`, its time, and the camera's number for it. */
export interface FrameFile {
  file: string;
  t_ms: number;
  index: number | null;
}

/** The grid a take's frames decode to, from their size in device pixels. */
export function analysisGrid(
  device: { width: number; height: number },
  devicePerCss: number,
  frames: number,
): { width: number; height: number; cell_css: number } {
  const cssWidth = device.width / devicePerCss;
  const cssHeight = device.height / devicePerCss;
  const validDimension = (value: number): boolean => value > 0 && value <= Number.MAX_SAFE_INTEGER;
  if (
    !validDimension(device.width) ||
    !validDimension(device.height) ||
    !validDimension(devicePerCss) ||
    !validDimension(cssWidth) ||
    !validDimension(cssHeight) ||
    !Number.isSafeInteger(frames) ||
    frames < 0 ||
    frames > MAX_DECODED_BYTES
  ) {
    throw new Error('cannot choose a measurement grid for these frame dimensions or count');
  }
  for (let cell = CELL_CSS_PX; ; cell *= 2) {
    const width = Math.max(1, Math.round(cssWidth / cell));
    const height = Math.max(1, Math.round(cssHeight / cell));
    if (frames * width * height <= MAX_DECODED_BYTES) {
      return { width, height, cell_css: cell };
    }
  }
}

/** A take’s real frame directory, safe to write on one line of an ffconcat list. */
export function frameDirectory(takeDir: string): string {
  const directory = resolve(takeDir, 'frames');
  if (/[\r\n]/u.test(directory) || !lstatSync(directory).isDirectory()) {
    throw new Error('the take must contain a frame directory with a single-line path');
  }
  return directory;
}

const PNG_MAGIC = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const JPEG_MAGIC = Buffer.from([255, 216, 255]);

/** Resolve and check an image before ffmpeg probes its contents. */
export function frameImagePath(directory: string, file: string): string {
  const match = /^[a-z0-9][a-z0-9._-]*\.(?:jpe?g|png)$/iu.exec(file);
  if (match?.[0] !== file) {
    throw new Error('the take contains an invalid frame name');
  }
  const path = join(directory, file);
  if (lstatSync(path, { throwIfNoEntry: false })?.isFile() !== true) {
    throw new Error(`the take frame ${file} must be a regular file`);
  }
  const magic = file.toLowerCase().endsWith('.png') ? PNG_MAGIC : JPEG_MAGIC;
  const header = Buffer.alloc(magic.length);
  const fd = openSync(path, 'r');
  try {
    if (readSync(fd, header, 0, header.length, 0) !== magic.length || !magic.equals(header)) {
      throw new Error(`the take frame ${file} is not a valid PNG or JPEG image`);
    }
  } finally {
    closeSync(fd);
  }
  return path;
}

/** Decode `frames` (in time order) from `takeDir/frames/` to luma cells on `grid`. */
export function decodeFrames(
  takeDir: string,
  frames: readonly FrameFile[],
  grid: { width: number; height: number; cell_css: number },
): FrameSequence {
  if (frames.length === 0) {
    return { ...grid, frames: [] };
  }
  const directory = frameDirectory(takeDir);
  const cells = grid.width * grid.height;
  const bytes = frames.length * cells;
  const scratch = mkdtempSync(join(tmpdir(), 'vidtk-measure-'));
  try {
    const list = join(scratch, 'frames.txt');
    writeFileAtomic(
      list,
      frames
        .map((frame) => frameImagePath(directory, frame.file))
        // A duration for each file, which a PNG has none of in a concat (DECODE_STDERR_BYTES);
        // passthrough keeps every frame whatever its timestamp.
        .map((path) => `file '${path.replaceAll("'", "'\\''")}'\nduration 1\n`)
        .join(''),
    );
    const result = spawnSync(
      findProgram('ffmpeg'),
      [
        ...['-v', 'error', '-f', 'concat', '-safe', '0', '-protocol_whitelist', 'file'],
        ...['-i', list, '-map', '0:v'],
        // Every file is one frame: by default a concat of stills can drop frames it gives
        // equal timestamps (pictureHashes, src/core/frames.ts).
        ...['-fps_mode', 'passthrough'],
        ...['-vf', `scale=${String(grid.width)}:${String(grid.height)}:flags=area`],
        ...['-pix_fmt', 'gray', '-f', 'rawvideo', '-'],
      ],
      {
        maxBuffer: bytes + DECODE_STDERR_BYTES,
        timeout: DECODE_BOUND_MS,
        stdio: ['ignore', 'pipe', 'pipe'],
      },
    );
    // A program that cannot be spawned, or that overran the buffer, can leave both streams
    // null despite the declared type (src/core/tools.ts).
    const stderr = (result.stderr as Buffer | null)?.toString() ?? '';
    // ffmpeg's errors, one line: it exits 0 after a concat input it could not open.
    const said = stderr
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '')
      .join('; ');
    if (result.error !== undefined || result.status !== 0) {
      const why =
        result.error?.message ??
        (said !== ''
          ? said
          : result.signal === null
            ? `it exited ${String(result.status)}`
            : `it was stopped by ${result.signal}`);
      throw new Error(`ffmpeg could not decode the frames to measure: ${why}`);
    }
    const out = result.stdout as Buffer;
    if (out.length !== bytes) {
      throw new Error(
        `ffmpeg decoded ${String(Math.floor(out.length / cells))} of ${String(frames.length)} frames to measure` +
          (said === '' ? '' : `: ${said}`),
      );
    }
    return {
      ...grid,
      frames: frames.map((frame, i) => ({
        t_ms: frame.t_ms,
        index: frame.index,
        luma: new Uint8Array(out.buffer, out.byteOffset + i * cells, cells),
      })),
    };
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
