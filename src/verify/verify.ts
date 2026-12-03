/**
 * `verify`: check that a rendered video changes exactly where its cast does.
 *
 * Each output event must change the picture on the first frame at or after it, and the
 * picture must not change on any other frame. Run it on a lossless render: a lossy
 * encode refreshes the picture at each keyframe, which reads as change.
 */

import { spawnSync } from '../core/commands.js';
import { existsSync, readFileSync } from 'node:fs';
import { parseCast } from '../backends/terminal/cast.js';
import { CliError } from '../core/errors.js';
import { expectedChangeFrames, parseChangedFrames } from '../core/frames.js';
import { findProgram } from '../core/tools.js';
import { masterInfo } from '../render/capture.js';

export interface VerifyResult {
  ok: boolean;
  expected_change_frames: number;
  observed_change_frames: number;
  missing: number[];
  unexpected: number[];
}

/**
 * Check `videoPath` against `castPath` at `fps`, which defaults to the video's own frame
 * rate: a master is captured at `video.fps`, and its stream records which.
 */
export function verify(castPath: string, videoPath: string, fps?: number): VerifyResult {
  // Inputs first, so a wrong path is reported as one whatever the host has installed.
  if (!existsSync(castPath)) {
    throw new CliError(`cast not found: ${castPath}`);
  }
  const cast = parseCast(readFileSync(castPath, 'utf8'));
  if (!existsSync(videoPath)) {
    throw new CliError(`video not found: ${videoPath}`);
  }
  const ffmpeg = findProgram('ffmpeg');
  const rate = fps ?? masterInfo(videoPath, 1).fps;
  const expected = expectedChangeFrames(
    cast.events.filter((e) => e.code === 'o').map((e) => e.time),
    rate,
  );
  const result = spawnSync(
    ffmpeg,
    [
      '-loglevel',
      'error',
      '-i',
      videoPath,
      '-vf',
      'format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YMAX:file=-',
      '-f',
      'null',
      '-',
    ],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 },
  );
  if (result.status !== 0) {
    throw new CliError(`ffmpeg could not read ${videoPath}: ${result.stderr.trim()}`);
  }
  const observed = parseChangedFrames(result.stdout);
  const missing = [...expected].filter((f) => !observed.has(f)).sort((a, b) => a - b);
  const unexpected = [...observed].filter((f) => !expected.has(f)).sort((a, b) => a - b);
  return {
    ok: missing.length === 0 && unexpected.length === 0,
    expected_change_frames: expected.size,
    observed_change_frames: observed.size,
    missing: missing.slice(0, 20),
    unexpected: unexpected.slice(0, 20),
  };
}
