/**
 * A calibration profile as lines for a person: what the camera delivered, how well it
 * timed and read what it filmed, whether it caught the positive controls, and the
 * resolution the audit reads metrics against. `--json` prints the profile itself.
 */

import type { CalibrationProfile, Measure, RunProfile } from '../measure/calibration.js';

const fixed = (value: number | null, digits = 1): string =>
  value === null ? '?' : value.toFixed(digits);

/** A measure as its median and, over several runs, the range of the runs. */
export function measureText(measure: Measure | undefined, unit: string, digits = 1): string {
  if (measure === undefined || measure.median === null) {
    return '?';
  }
  const present = measure.runs.filter((value): value is number => value !== null);
  const range =
    present.length > 1 && measure.spread !== null && measure.spread > 0
      ? ` (${fixed(Math.min(...present), digits)} to ${fixed(Math.max(...present), digits)})`
      : '';
  return `${fixed(measure.median, digits)}${unit}${range}`;
}

/** Each control's cue with the runs that found it out of the runs that filmed it. */
function controlText(runs: readonly RunProfile[]): string {
  const cues = [...new Set(runs.flatMap((run) => run.controls.map((control) => control.cue)))];
  return cues
    .map((cue) => {
      const controls = runs.flatMap((run) => run.controls.filter((c) => c.cue === cue));
      const found = controls.filter((c) => c.found).length;
      return `${cue} ${String(found)}/${String(controls.filter((c) => c.filmed).length)}`;
    })
    .join(', ');
}

/** The profile of a GUI camera as lines; the verdict's reasons follow them. */
export function guiProfileLines(profile: CalibrationProfile<RunProfile>): string[] {
  const m = profile.measures;
  const { runs } = profile;
  const margins = runs.map((run) => run.fidelity.min_luma_margin).filter((v) => v !== null);
  const distances = runs.map((run) => run.fidelity.worst_bar_distance).filter((v) => v !== null);
  const window =
    profile.window === null
      ? ''
      : ` at ${String(profile.window.width)}x${String(profile.window.height)}, scale ${String(profile.window.scale)}`;
  const overhead = runs.some((run) => run.overhead !== null)
    ? `page frame p95 ${measureText(m.overhead_camera_on_p95_ms, ' ms')} with the camera, ` +
      `${measureText(m.overhead_camera_off_p95_ms, ' ms')} without; late ` +
      `${measureText(m.overhead_camera_on_late_pct, '%')} and ${measureText(m.overhead_camera_off_late_pct, '%')}`
    : 'not measured: no camera-off takes';
  const r = profile.resolution;
  return [
    `${profile.backend} calibration, ${profile.camera} camera, ${String(profile.repeats)} runs${window}`,
    `  refresh          ${fixed(profile.refresh_hz)} Hz (${fixed(profile.expected_interval_ms, 2)} ms a frame)`,
    `  holds            delivered ${measureText(m.hold_delivered_pct, '%')}, longest miss ` +
      `${measureText(m.hold_longest_miss_frames, ' frames', 0)}, worst window ` +
      measureText(m.hold_worst_window_dropped_pct, '% dropped'),
    `  boundaries       delivered ${measureText(m.boundary_delivered_pct, '%')}, longest miss ` +
      measureText(m.boundary_longest_miss_frames, ' frames', 0),
    `  repeats          ${measureText(m.repeated_frames, ' repeated', 0)}, ${measureText(m.partial_frames, ' partial', 0)}`,
    `  timestamp error  median ${measureText(m.timestamp_error_median_ms, ' ms')}, p95 ` +
      `${measureText(m.timestamp_error_p95_ms, ' ms')}, max ${measureText(m.timestamp_error_max_ms, ' ms')}`,
    `  input to frame   median ${measureText(m.input_to_first_frame_median_ms, ' ms')}, max ` +
      measureText(m.input_to_first_frame_max_ms, ' ms'),
    `  fidelity         ${measureText(m.readable_pct, '% read')}; luma margin at least ` +
      `${margins.length === 0 ? '?' : fixed(Math.min(...margins))}; colour distance at most ` +
      (distances.length === 0 ? '?' : fixed(Math.max(...distances))),
    `  controls         ${controlText(runs)}`,
    `  overhead         ${overhead}`,
    `  resolution       latency ${fixed(r.latency_ms)} ms, stall ${fixed(r.stall_frames, 0)} frames, ` +
      `hitch ${fixed(r.hitch_ms_per_s)} ms/s, dropped ${fixed(r.dropped_pct)}%`,
  ];
}
