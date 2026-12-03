/**
 * A calibration profile as lines for a person: first what a profile of this camera can
 * measure, then its quality dimension by dimension (each a score out of 100, its gap from
 * a capture identical to what was drawn, its grade, and the value it comes from), the positive
 * controls measured against their injected sizes, and the likely causes of anything below
 * good with what to try. `--json` prints the profile itself.
 */

import { DROP_WINDOW_MS } from '../measure/analyse.js';
import type { RunProfile } from '../measure/calibration.js';
import { type CalibrationProfile, DIMENSIONS, type ScoreChange } from '../measure/quality.js';

const fixed = (value: number | null | undefined, digits = 1): string =>
  value === null || value === undefined ? '?' : value.toFixed(digits);

/** The quality table, shared by every backend's profile. */
export function qualityTable(profile: CalibrationProfile): string[] {
  const { quality } = profile;
  const runs = quality.runs.filter((score) => score !== null);
  const lines = [
    `Quality: ${fixed(quality.score, 0)} of 100 (${quality.grade ?? 'not scored'}), ` +
      `${fixed(quality.gap, 0)} short of a capture identical to what was drawn` +
      (runs.length > 1 ? `; runs ${runs.map((score) => fixed(score, 0)).join(', ')}` : ''),
    `  ${'dimension'.padEnd(10)} ${'score'.padStart(5)} ${'spread'.padStart(6)}  ${'grade'.padEnd(9)}  measured`,
  ];
  for (const name of DIMENSIONS) {
    const scored = quality.dimensions[name];
    if (scored === undefined) {
      continue;
    }
    const spread =
      scored.spread === null || scored.runs.filter((score) => score !== null).length < 2
        ? ''
        : fixed(scored.spread);
    lines.push(
      `  ${name.padEnd(10)} ${fixed(scored.score).padStart(5)} ${spread.padStart(6)}  ` +
        `${scored.grade.padEnd(9)}  ${scored.value}`,
    );
  }
  if (profile.failed_runs.length > 0) {
    lines.push(
      ...profile.failed_runs.map(
        (each) => `  run ${String(each.run)} not measured: ${each.reasons.join('; ')}`,
      ),
    );
  }
  return lines;
}

/** The likely causes of anything below good, and what to try; none when nothing is. */
export function causeLines(profile: CalibrationProfile): string[] {
  return profile.causes.length === 0
    ? []
    : [
        '',
        'Causes and remedies:',
        ...profile.causes.flatMap((cause) => [
          `  ${cause.dimension}: ${cause.cause}`,
          `    try: ${cause.remedy}`,
        ]),
      ];
}

/**
 * Each control's injected size, the size each run's page drew where any differed, and
 * what each run measured of it, with its scores against what the page drew.
 */
function controlLines(runs: readonly RunProfile[]): string[] {
  const cues = [...new Set(runs.flatMap((run) => run.controls.map((control) => control.cue)))];
  return cues.map((cue) => {
    const controls = runs.map((run) => run.controls.find((control) => control.cue === cue));
    const known = controls.find((control) => control !== undefined)!;
    const measured = controls
      .map((control) =>
        control === undefined ? '-' : control.measured === null ? 'none' : String(control.measured),
      )
      .join(', ');
    const scores = controls.map((control) =>
      fixed(control === undefined ? null : 100 * control.score, 0),
    );
    const drawn = controls.some(
      (control) => control !== undefined && control.expected !== control.injected,
    )
      ? `, drawn as ${controls.map((control) => (control === undefined ? '-' : String(control.expected))).join(', ')}`
      : '';
    return (
      `  ${cue.padEnd(8)} ${String(known.injected)} ${known.unit === 'frames' && known.injected === 1 ? 'frame' : known.unit} injected${drawn}; measured ${measured}; ` +
      `score ${scores.join(', ')}`
    );
  });
}

/** What a GUI profile can measure, then its quality, controls, and causes. */
export function guiProfileLines(profile: CalibrationProfile<RunProfile>): string[] {
  const r = profile.resolution;
  const window =
    profile.window === null
      ? ''
      : ` at ${String(profile.window.width)}x${String(profile.window.height)}, scale ${String(profile.window.scale)}`;
  const measured = profile.runs.length;
  const windows = r.missed_in_window
    .filter((each) => [16, 64, 256].includes(each.slots))
    .map((each) => `${String(each.missed)} in ${String(each.slots)}`)
    .join(', ');
  const seen = (control: { measured: number; runs: number } | null): string =>
    control === null
      ? 'not measured'
      : control.measured === control.runs
        ? `detected in all ${String(control.runs)} runs`
        : control.measured === 0
          ? `not detected (0 of ${String(control.runs)} runs)`
          : `detected in ${String(control.measured)} of ${String(control.runs)} runs`;
  return [
    `${profile.backend} calibration, ${profile.camera} camera, ${String(measured)} of ${String(profile.repeats)} runs measured${window}` +
      (profile.engine === null ? '' : `; ${profile.engine}`),
    profile.summary,
    '',
    'What this calibration can measure:',
    `  latency          to ±${fixed(r.latency_ms, 0)} ms: capture times at p95, plus the runs' spread`,
    `  stalls           of ${r.stall_frames === null ? '?' : String(r.stall_frames + 1)}+ frames: ` +
      (r.stall_frames === 0
        ? 'the camera alone made none'
        : `the camera alone made stalls of up to ${fixed(r.stall_frames, 0)} (${fixed(r.stall_frames_median, 0)} in the median run)`) +
      (r.stall_size_error_frames === null || r.stall_size_error_frames === 0
        ? ''
        : `; sizes read up to ${String(r.stall_size_error_frames)} ${r.stall_size_error_frames === 1 ? 'frame' : 'frames'} off`),
    `  missed frames    ${r.missed_in_window.every((each) => each.missed === 0) ? 'any: the camera alone made none look missed' : `more than the camera alone made look missed: ${windows} page frames`}`,
    `  dropped          above ${fixed(r.dropped_pct)}% in a ${String(DROP_WINDOW_MS)} ms window, hitch above ${fixed(r.hitch_ms_per_s)} ms/s`,
    `  1-frame flashes  ${seen(r.flash)}`,
    `  layout shifts    ${seen(r.shift)}`,
    `  transitions      ${r.transition_ms === null ? 'not measured' : `first change and settle within ${fixed(r.transition_ms)} ms of the frames that drew them`}`,
    `  refresh          ${fixed(profile.refresh_hz)} Hz (${fixed(profile.expected_interval_ms, 2)} ms a frame)`,
    '',
    ...qualityTable(profile),
    '',
    'Controls: the size injected, the size the page drew where it differed, and what each run measured:',
    ...controlLines(profile.runs),
    ...causeLines(profile),
  ];
}

/** Two profiles compared score by score (`vidtk calibrate --compare`). */
export function compareLines(
  files: readonly [string, string],
  drift: string,
  changes: readonly ScoreChange[],
): string[] {
  return [
    `${files[0]} to ${files[1]}: ${drift}`,
    ...changes.map(
      (change) =>
        `  ${change.name.padEnd(10)} ${fixed(change.before).padStart(5)} to ${fixed(change.after).padStart(5)}` +
        `  noise ±${fixed(change.noise_floor)}  ${change.drift}`,
    ),
  ];
}
