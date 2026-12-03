/**
 * Compare two lossless masters frame by frame: `node dist/scripts/compare-frames.js a.mp4 b.mp4`.
 *
 * The same-frames check (`.github/workflows/ci.yml`, job `same-frames`) renders one cast
 * with the toolkit before and after a change to how frames are captured, and requires the
 * decoded frames to match. They are allowed to differ by at most TOLERANCE per channel:
 * Chrome dithers the stage's background gradient, and two renders by the same toolkit, in
 * the same Chrome, already differ by exactly 1 in a few frames (2 of 639 frames of the
 * fixture on 2026-12-01, all inside the gradient margin). A real change to what is drawn,
 * such as glyph rasterization or a colour, differs by far more than 1.
 *
 * Prints a JSON summary and exits 1 when the frame counts differ or any frame differs by
 * more than TOLERANCE, 2 on a usage or decoding error.
 */

import { spawn } from 'node:child_process';

export const TOLERANCE = 1;

interface Summary {
  ok: boolean;
  frames: [number, number];
  identical: number;
  within_tolerance: number[];
  beyond_tolerance: { frame: number; max_difference: number }[];
}

function probeSize(video: string): Promise<[number, number]> {
  return new Promise((resolve, reject) => {
    const child = spawn('ffprobe', [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'stream=width,height',
      '-of',
      'csv=p=0',
      video,
    ]);
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      const [width, height] = out.trim().split(',').map(Number);
      if (code !== 0 || !width || !height) {
        reject(new Error(`cannot read the size of ${video}`));
      } else {
        resolve([width, height]);
      }
    });
  });
}

/**
 * Decoded RGB frames of `video`, one Buffer of `frameBytes` at a time. A decoder that
 * fails, or stops partway through a frame, is an error: otherwise a video that cannot be
 * decoded would read as one with no frames, and two of them would compare equal.
 */
async function* frames(video: string, frameBytes: number): AsyncGenerator<Buffer> {
  const child = spawn(
    'ffmpeg',
    ['-loglevel', 'error', '-i', video, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
    },
  );
  const status = new Promise<number | null>((resolve, reject) => {
    child.on('error', reject);
    child.on('close', resolve);
  });
  let pending = Buffer.alloc(0);
  for await (const chunk of child.stdout) {
    pending = Buffer.concat([pending, chunk as Buffer]);
    while (pending.length >= frameBytes) {
      yield pending.subarray(0, frameBytes);
      pending = pending.subarray(frameBytes);
    }
  }
  const code = await status;
  if (code !== 0) {
    throw new Error(`ffmpeg could not decode ${video} (status ${String(code)})`);
  }
  if (pending.length > 0) {
    throw new Error(`${video} ended partway through a frame`);
  }
}

function maxDifference(a: Buffer, b: Buffer): number {
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    const d = Math.abs(a[i]! - b[i]!);
    if (d > max) {
      max = d;
    }
  }
  return max;
}

export async function compare(a: string, b: string): Promise<Summary> {
  const [sizeA, sizeB] = await Promise.all([probeSize(a), probeSize(b)]);
  if (sizeA[0] !== sizeB[0] || sizeA[1] !== sizeB[1]) {
    throw new Error(`sizes differ: ${sizeA.join('x')} and ${sizeB.join('x')}`);
  }
  const frameBytes = sizeA[0] * sizeA[1] * 3;
  const left = frames(a, frameBytes);
  const right = frames(b, frameBytes);
  const summary: Summary = {
    ok: true,
    frames: [0, 0],
    identical: 0,
    within_tolerance: [],
    beyond_tolerance: [],
  };
  for (;;) {
    const [x, y] = await Promise.all([left.next(), right.next()]);
    if (!x.done) {
      summary.frames[0]++;
    }
    if (!y.done) {
      summary.frames[1]++;
    }
    if (x.done || y.done) {
      // Count what is left of the longer one, so the summary says by how much they differ.
      if (!(x.done && y.done)) {
        const side = x.done ? 1 : 0;
        for await (const _frame of x.done ? right : left) {
          summary.frames[side]++;
        }
      }
      break;
    }
    if (x.value.equals(y.value)) {
      summary.identical++;
      continue;
    }
    const frame = summary.frames[0] - 1;
    const difference = maxDifference(x.value, y.value);
    if (difference <= TOLERANCE) {
      summary.within_tolerance.push(frame);
    } else {
      summary.beyond_tolerance.push({ frame, max_difference: difference });
    }
  }
  if (summary.frames[0] === 0) {
    throw new Error(`no frames decoded from ${a}`);
  }
  summary.ok = summary.frames[0] === summary.frames[1] && summary.beyond_tolerance.length === 0;
  return summary;
}

if (process.argv[1]?.endsWith('compare-frames.js')) {
  const [a, b] = process.argv.slice(2);
  if (a === undefined || b === undefined) {
    process.stderr.write('usage: compare-frames <a.mp4> <b.mp4>\n');
    process.exitCode = 2;
  } else {
    try {
      const summary = await compare(a, b);
      process.stdout.write(
        `${JSON.stringify({ ...summary, beyond_tolerance: summary.beyond_tolerance.slice(0, 20) }, null, 2)}\n`,
      );
      process.exitCode = summary.ok ? 0 : 1;
    } catch (error) {
      process.stderr.write(`compare-frames: ${(error as Error).message}\n`);
      process.exitCode = 2;
    }
  }
}
