/**
 * Frame arithmetic and frame pictures, shared by the terminal and GUI pipelines.
 *
 * `firstFrameAtOrAfter`, `expectedChangeFrames`, and `parseChangedFrames` are the frame
 * placement of the terminal `verify`, which Metabrowser's gui-demo borrowed
 * (`core/frames.mjs`) and is folded back here. gui-demo added the rest: change found by
 * hashing decoded RGB frames (`changedFramesByHash`), which a composite needs, and the
 * disk policy of a take (`pruneRepeatedFrames`).
 */

import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { execFileText } from './commands.js';
import { writeFileAtomic } from './fsutil.js';
import { findProgram } from './tools.js';

/** The pixel size of a PNG or JPEG, from its header. */
export function imageSize(image: Buffer): { width: number; height: number } {
  if (image.length >= 24 && image.readUInt32BE(0) === 0x89504e47) {
    return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) };
  }
  // JPEG: walk the segments to the start-of-frame marker, which holds the size.
  for (let at = 2; at + 9 < image.length;) {
    const marker = image[at + 1]!;
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { width: image.readUInt16BE(at + 7), height: image.readUInt16BE(at + 5) };
    }
    at += 2 + image.readUInt16BE(at + 2);
  }
  throw new Error('not a PNG or JPEG with a readable size');
}

/**
 * The frame an event appears in: the first i with event <= i / fps. This repeats the
 * renderer's own float comparison; a tolerance would disagree with it for events that sum,
 * through float noise, to just past a frame boundary.
 */
export function firstFrameAtOrAfter(event: number, fps: number): number {
  let i = Math.ceil(event * fps);
  while (i > 0 && event <= (i - 1) / fps) {
    i--;
  }
  while (event > i / fps) {
    i++;
  }
  return i;
}

export function expectedChangeFrames(eventTimes: readonly number[], fps: number): Set<number> {
  const frames = new Set(eventTimes.map((t) => firstFrameAtOrAfter(t, fps)));
  frames.delete(0);
  return frames;
}

/** Parse ffmpeg's per-frame YMAX of consecutive-frame differences; tblend frame k compares k and k+1. */
export function parseChangedFrames(metadata: string): Set<number> {
  const changed = new Set<number>();
  let frame: number | undefined;
  for (const line of metadata.split('\n')) {
    const header = /^frame:(\d+)/.exec(line);
    if (header) {
      frame = Number(header[1]);
    }
    const ymax = /YMAX=([\d.]+)/.exec(line);
    if (ymax && frame !== undefined && Number(ymax[1]) > 0) {
      changed.add(frame + 1);
    }
  }
  return changed;
}

/**
 * The frames whose decoded pixels differ from the frame before, from ffmpeg's `framehash`
 * output of the master decoded to RGB (one line per frame, the hash last).
 *
 * The terminal `verify` reads change from a gray difference (`parseChangedFrames`), which
 * is exact for terminal text. A composite also changes by a faint color step, such as a
 * row's hover tint or an overlay one step into a fade, and a gray conversion can round
 * that to no difference. A hash of the RGB frame sees every change.
 */
export function changedFramesByHash(framehash: string): { changed: Set<number>; frames: number } {
  const changed = new Set<number>();
  let previous: string | undefined;
  let frames = 0;
  for (const line of framehash.split('\n')) {
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const hash = line.slice(line.lastIndexOf(',') + 1).trim();
    if (previous !== undefined && hash !== previous) {
      changed.add(frames);
    }
    previous = hash;
    frames += 1;
  }
  return { changed, frames };
}

/**
 * The bound on decoding a take's frames to compare their pictures: about 15 s for 1,435
 * frames of 2400x1640 JPEG at a load average of 50 on a 10-core Mac (gui-demo), about
 * 0.01 s a frame. A camera that delivers 60 frames a second makes a take of T seconds
 * decode in about 0.6 T, so a 150 s take decodes in about 90 s.
 */
export const DECODE_BOUND_MS = 120_000;

/**
 * Each captured frame's picture, as an MD5 of its decoded pixels, from one ffmpeg pass
 * over the files in order.
 */
export async function pictureHashes(dir: string, files: readonly string[]): Promise<string[]> {
  if (files.length === 0) {
    return [];
  }
  const list = join(dir, '.pictures.txt');
  writeFileAtomic(list, files.map((file) => `file '${file.replaceAll("'", "'\\''")}'\n`).join(''));
  try {
    let stdout: string;
    try {
      ({ stdout } = await execFileText(
        findProgram('ffmpeg'),
        [
          '-v',
          'error',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          list,
          '-map',
          '0:v',
          // One line for every file: by default ffmpeg drops the frames a concat of PNGs
          // gives equal timestamps (3 of 10 of a stepped take's frames survived).
          '-fps_mode',
          'passthrough',
          '-pix_fmt',
          'rgb24',
          '-f',
          'framemd5',
          '-',
        ],
        { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: DECODE_BOUND_MS },
      ));
    } catch (error) {
      const failed = error as Error & { stderr?: string; killed?: boolean };
      const stderr = failed.stderr?.trim() ?? '';
      const why = failed.killed
        ? `not done in ${DECODE_BOUND_MS / 1000} s`
        : stderr === ''
          ? failed.message
          : stderr;
      throw new Error(`ffmpeg could not decode the frames: ${why}`, { cause: error });
    }
    const hashes = stdout
      .split('\n')
      .filter((line) => line !== '' && !line.startsWith('#'))
      .map((line) => (line.split(',').at(-1) ?? '').trim());
    if (hashes.length !== files.length) {
      throw new Error(`ffmpeg decoded ${hashes.length} of ${files.length} frames`);
    }
    return hashes;
  } finally {
    rmSync(list, { force: true });
  }
}

export interface PrunedFrames<F> {
  kept: (F & { picture: string })[];
  dropped: number;
  bytes_before: number;
  bytes_after: number;
}

/**
 * Delete each captured frame whose picture equals the frame before's, and give every
 * frame that stays its picture's hash (`picture`), which `composeStage` compares frames
 * by in place of their bytes.
 *
 * The disk policy for a take. A window camera delivers about 57 frames a second whether or
 * not the page changed (gui-demo's quick take: 1,487 frames of 2400x1640 JPEG at 0.6 MB
 * each, 850 MB for 26 s, of which 622 frames were distinct). The composite never uses a
 * repeat, so deleting it right after capture leaves the video identical and the take
 * bounded by what changed, not by the camera's rate. Only consecutive repeats go: a frame
 * that equals an earlier one but not the one before (a caret blinking back) is a change
 * the stage must show and stays.
 *
 * Pictures are compared, not bytes: two JPEGs of slightly different pixels can decode to
 * the same picture, which a frame-exact check would then expect to see change and find
 * unchanged.
 */
export async function pruneRepeatedFrames<F extends { file: string; bytes: number }>(
  dir: string,
  frames: readonly F[],
): Promise<PrunedFrames<F>> {
  const pictures = await pictureHashes(
    dir,
    frames.map((frame) => frame.file),
  );
  const kept: (F & { picture: string })[] = [];
  let previous = '';
  let bytesBefore = 0;
  let bytesAfter = 0;
  for (const [index, frame] of frames.entries()) {
    const picture = pictures[index]!;
    bytesBefore += frame.bytes;
    if (picture === previous) {
      rmSync(join(dir, frame.file));
      continue;
    }
    previous = picture;
    bytesAfter += frame.bytes;
    kept.push({ ...frame, picture });
  }
  return {
    kept,
    dropped: frames.length - kept.length,
    bytes_before: bytesBefore,
    bytes_after: bytesAfter,
  };
}
