/**
 * Make a calibration fixture (`tests/fixtures/calibration` and its siblings) from a real calibration
 * directory (`vidtk calibrate --out`): one step of one run, its frames trimmed to a window
 * around the cue's defect, each read at the analysis size (`ANALYSIS_SCALE`, the way
 * `vidtk calibrate` reads a take) and stored as PNG. Frames already at the analysis size
 * are read in-process (src/measure/rgb.ts), so the golden session and the unit tests
 * measure a fixture where ffmpeg is not installed; making one needs ffmpeg.
 *
 *   node dist/scripts/calibration-fixture.js <calibration dir> <run> <cue> <out dir> [<before ms> <after ms>]
 *
 * The window runs from `before` ms before the page drew the cue's first defect (its first
 * frame, for a cue with none) to `after` ms after it, on the take's clock; with no window,
 * the whole step. Every other record of the step is kept, its closing scans and end among
 * them, so its hold still starts and ends where it did. The take record keeps what the
 * profile reads; its settings, which name nothing the profile uses, are dropped, and its
 * scenario is named by file name alone. The page's log is trimmed to the frames around the
 * kept ones, and its cues, defects, inputs, and the cues its constants declare to the
 * one kept, so the fixture's profile judges the one control it filmed.
 */

import { mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { runFiles } from '../src/calibrate/film.js';
import { readSnapshot } from '../src/calibrate/measure.js';
import { writeFileAtomic, writeJsonAtomic } from '../src/core/fsutil.js';
import { ofKind, readTrack, type TrackRecord } from '../src/core/track.js';
import type { RgbImage } from '../src/measure/barcode.js';
import { ANALYSIS_SCALE } from '../src/measure/calibration.js';
import { eachRgbFrame } from '../src/measure/rgb.js';

/** Records kept from before the step's first record, for the frames that lead into it. */
const LEAD_S = 0.1;
/** The page frames kept either side of the kept records, for the frames the camera delivered late. */
const PAGE_MARGIN_MS = 250;

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return c >>> 0;
});

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) {
    c = CRC_TABLE[(c ^ byte) & 0xff]! ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/**
 * Encode RGB as an 8-bit PNG, each row with the filter whose output sums smallest (the
 * usual heuristic), or with `filter` for every row.
 */
export function encodePng(image: RgbImage, filter?: number): Buffer {
  const { width, height, data } = image;
  const stride = width * 3;
  const raw = Buffer.alloc(height * (stride + 1));
  const at = (y: number, x: number): number => (y < 0 || x < 0 ? 0 : data[y * stride + x]!);
  for (let y = 0; y < height; y++) {
    let best: Buffer | null = null;
    let bestType = 0;
    let bestCost = Number.POSITIVE_INFINITY;
    for (const type of filter === undefined ? [0, 1, 2, 3, 4] : [filter]) {
      const row = Buffer.alloc(stride);
      let cost = 0;
      for (let x = 0; x < stride; x++) {
        const a = at(y, x - 3);
        const b = at(y - 1, x);
        const c = at(y - 1, x - 3);
        const p = a + b - c;
        const predicted = [
          0,
          a,
          b,
          Math.floor((a + b) / 2),
          Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c)
            ? a
            : Math.abs(p - b) <= Math.abs(p - c)
              ? b
              : c,
        ][type]!;
        const value = (at(y, x) - predicted) & 0xff;
        row[x] = value;
        cost += value < 128 ? value : 256 - value;
      }
      if (cost < bestCost) {
        best = row;
        bestType = type;
        bestCost = cost;
      }
    }
    raw[y * (stride + 1)] = bestType;
    best!.copy(raw, y * (stride + 1) + 1);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', new Uint8Array()),
  ]);
}

const TAKE_KEPT = [
  't',
  'kind',
  'track_version',
  'ok',
  'failures',
  'title',
  'backend',
  'window',
  'overlays',
  'camera',
  'frames',
  'clock',
  'duration_seconds',
  'machine',
] as const;

async function main(): Promise<void> {
  const [dir, runText, cue, out, beforeText, afterText] = process.argv.slice(2);
  if (dir === undefined || runText === undefined || cue === undefined || out === undefined) {
    throw new Error(
      'usage: calibration-fixture <calibration dir> <run> <cue> <out dir> [<before ms> <after ms>]',
    );
  }
  const files = runFiles(dir, Number(runText), 'on');
  const records = readTrack(join(files.take, 'track.jsonl'));
  const begin = ofKind(records, 'step').find(
    (record) => record.phase === 'begin' && (record as { wait?: unknown }).wait === `done(${cue})`,
  );
  if (begin === undefined) {
    throw new Error(`no step waits for done(${cue})`);
  }
  const end = ofKind(records, 'step').find(
    (record) => record.step === begin.step && record.phase === 'end',
  );
  if (end === undefined) {
    throw new Error(`step ${String(begin.step)} never ended`);
  }
  const from = begin.t - LEAD_S;
  const to = end.t;
  const inWindow = (record: TrackRecord): boolean =>
    typeof record.t === 'number' && record.t >= from && record.t <= to;
  const snapshot = readSnapshot(files.record);
  const take = records.find((record) => record.kind === 'take') as Record<string, unknown>;
  const epoch = (take.clock as { epoch_ms: number }).epoch_ms;
  const pageMs = (i: number): number => snapshot.time_origin_ms + snapshot.frames.t[i]! - epoch;
  // The frames kept: the cue's window, or the whole step.
  const kept = snapshot.cues.find((each) => each.name === cue);
  const defect = snapshot.defects.find(
    (each) => each.cue === kept?.seq && (each.kind !== 'shift' || each.dx > 0),
  );
  const at = defect?.frame ?? kept?.start_frame ?? null;
  const window =
    beforeText === undefined || at === null
      ? null
      : {
          from: pageMs(at - snapshot.frames.first_id) / 1000 - Number(beforeText) / 1000,
          to: pageMs(at - snapshot.frames.first_id) / 1000 + Number(afterText ?? beforeText) / 1000,
        };
  const frames = ofKind(records, 'frame')
    .filter(inWindow)
    .filter((frame) => window === null || (frame.t >= window.from && frame.t <= window.to));
  const span = { from: frames[0]?.t ?? from, to: frames.at(-1)?.t ?? to };

  const fixture = runFiles(out, 1, 'on');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(fixture.take, 'frames'), { recursive: true });
  const { viewport } = snapshot.geometry;
  const size = {
    width: Math.round(viewport.w * ANALYSIS_SCALE),
    height: Math.round(viewport.h * ANALYSIS_SCALE),
  };
  const names = frames.map((frame) => frame.file.replace(/\.\w+$/, '.png'));
  await eachRgbFrame(
    join(files.take, 'frames'),
    frames.map((frame) => frame.file),
    size,
    (image, i) => {
      // Unfiltered rows compressed smallest here: JPEG noise defeats the predictors.
      writeFileAtomic(join(fixture.take, 'frames', names[i]!), encodePng(image, 0));
    },
  );

  const nameOf = new Map(frames.map((frame, i) => [frame.file, names[i]]));
  const keptRecords = records
    .filter(
      (record) =>
        record.kind !== 'take' &&
        inWindow(record) &&
        (record.kind !== 'frame' || nameOf.has((record as { file: string }).file)),
    )
    .map((record) =>
      record.kind === 'frame'
        ? { ...record, file: nameOf.get((record as { file: string }).file) }
        : record,
    );
  const takeRecord = {
    ...Object.fromEntries(TAKE_KEPT.filter((key) => key in take).map((key) => [key, take[key]])),
    scenario: 'calibrate.yaml',
    targets: 'calibrate.yaml',
  };
  writeFileAtomic(
    join(fixture.take, 'track.jsonl'),
    [takeRecord, ...keptRecords].map((record) => JSON.stringify(record)).join('\n') + '\n',
  );
  const receipt = JSON.parse(readFileSync(join(files.take, 'receipt.json'), 'utf8')) as Record<
    string,
    unknown
  >;
  writeJsonAtomic(join(fixture.take, 'receipt.json'), {
    ...takeRecord,
    track_version: undefined,
    tools: receipt.tools,
  });

  // The page's frames around the kept frames, on the take's clock.
  const ids = snapshot.frames.t
    .map((_, i) => i)
    .filter(
      (i) =>
        pageMs(i) >= span.from * 1000 - PAGE_MARGIN_MS &&
        pageMs(i) <= span.to * 1000 + PAGE_MARGIN_MS,
    );
  const lo = ids[0]!;
  const hi = ids.at(-1)!;
  const first = snapshot.frames.first_id + lo;
  const last = snapshot.frames.first_id + hi;
  const inRange = (frame: number | null | undefined): boolean =>
    typeof frame === 'number' && frame >= first && frame <= last;
  const raw = JSON.parse(readFileSync(files.record, 'utf8')) as Record<string, unknown> & {
    constants: Record<string, unknown> & { cues: Record<string, unknown> };
    frames: { t: number[]; cb: number[]; work: number[] };
    cues: { name: string; start_frame?: number | null }[];
    defects: { frame: number; cue?: number }[];
  };
  const pageFrom = span.from * 1000 + epoch - snapshot.time_origin_ms - PAGE_MARGIN_MS;
  const pageTo = span.to * 1000 + epoch - snapshot.time_origin_ms + PAGE_MARGIN_MS;
  const cues = raw.cues.filter((each) => each.name === cue);
  writeJsonAtomic(fixture.record, {
    ...raw,
    constants: {
      ...raw.constants,
      cues: Object.fromEntries(Object.entries(raw.constants.cues).filter(([name]) => name === cue)),
    },
    frames: {
      first_id: first,
      t: raw.frames.t.slice(lo, hi + 1),
      cb: raw.frames.cb.slice(lo, hi + 1),
      work: raw.frames.work.slice(lo, hi + 1),
    },
    cues,
    defects: raw.defects.filter((d) => d.cue === kept?.seq && inRange(d.frame)),
    inputs: (raw.inputs as { t: number }[]).filter((i) => i.t >= pageFrom && i.t <= pageTo),
    layout_shifts: (raw.layout_shifts as { t?: number }[] | undefined)?.filter(
      (shift) => typeof shift.t === 'number' && shift.t >= pageFrom && shift.t <= pageTo,
    ),
  });
  console.log(
    `${out}: step ${String(begin.step)} (${cue}), ${String(frames.length)} frames from ${span.from.toFixed(3)} to ${span.to.toFixed(3)} s, page frames ${String(first)} to ${String(last)}`,
  );
}

if (process.argv[1]?.endsWith('calibration-fixture.js') === true) {
  await main();
}
