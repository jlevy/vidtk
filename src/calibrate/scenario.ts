/**
 * The calibration scenarios `vidtk calibrate` films: the calibration stage
 * (`stage/calibrate.html`) driven through every cue with holds of constant motion between
 * them, and a short take of the same page with no camera, for the camera's overhead.
 * `examples/calibrate/calibrate.yaml` is the first of them for a person to take by hand;
 * `tests/calibrate.test.ts` holds its steps and targets equal to these.
 *
 * The steps are data the profile reads back (src/measure/calibration.ts): a step's wait
 * names the cue it ran, and its hold is constant motion.
 */

import type { GuiBackendName } from '../backends/camera.js';

/** The calibration stage's file under the package's `stage/` directory. */
export const CALIBRATION_PAGE = 'calibrate.html';

/**
 * The window every calibration films, in CSS pixels: the page's fixed layout needs at
 * least 960 by 600 (`CAL.minViewport`), and this is the size the page's measurements and
 * the example were made at.
 */
export const CALIBRATION_WINDOW = { width: 1200, height: 820 } as const;

/**
 * The device pixels per CSS pixel the calibration films at: 2, `video.scale`'s default, so
 * the camera is measured at the frame size the takes it calibrates are filmed at.
 */
export const CALIBRATION_SCALE = 2;

/**
 * The runs a calibration takes unless told otherwise: 3, the fewest whose spread says how
 * much a measure moves from run to run. On an M-series Mac at load average 10 to 16, three
 * Chrome runs (each a take, a camera-off take, and measuring) took 3 min 31 s, and three
 * terminal runs 24 s (docs/project/research/research-2026-12-02-capture-calibration.md).
 */
export const CALIBRATION_REPEATS = 3;

/** Seconds of constant motion after each step's wait: 60 frames at 60 Hz. */
export const CALIBRATION_HOLD_S = 1;

/** Seconds of constant motion that open the take, before any input. */
export const OPENING_HOLD_S = 2;

/**
 * Seconds of constant motion the camera-off take holds, for the page's frame times with no
 * camera: 300 frames at 60 Hz, as many as the camera-on take's holds give.
 */
export const OVERHEAD_HOLD_S = 5;

/** The targets and waits the steps name. */
export const CALIBRATION_TARGETS = {
  opened: ['ready'],
  targets: { cue: '#cue-$1', stage: '#stage' },
  waits: {
    // The page has drawn enough frames to know its refresh interval.
    ready: { present: ['#status[data-ready]'] },
    done: { present: ['#status[data-cue="$1"][data-state="done"]'] },
  },
};

/**
 * The steps: constant motion, a warm-up press and a key (the first mouse press in headless
 * Chrome 152 cost two frames, with or without a camera; later ones cost none), each cue by
 * key or by its button, and the input markers again.
 */
export const CALIBRATION_STEPS = [
  { chapter: 'Constant motion', hold: OPENING_HOLD_S },
  { chapter: 'Input markers', click: 'stage' },
  { key: 'm' },
  { chapter: 'Transitions', key: 'f', wait: 'done(fade)' },
  { click: 'cue(slide)', wait: 'done(slide)' },
  { key: 'w', wait: 'done(wipe)' },
  { chapter: 'Hitches', key: '1', wait: 'done(hitch1)' },
  { key: '2', wait: 'done(hitch2)' },
  { click: 'cue(hitch4)', wait: 'done(hitch4)' },
  { chapter: 'Layout shift and flash', key: 'l', wait: 'done(shift)' },
  { key: 'x', wait: 'done(flash)' },
  { chapter: 'Input markers again', click: 'stage' },
  { key: 'm' },
];

/** The settings every calibration scenario shares. */
function common(url: string, backend: GuiBackendName, scale: number): Record<string, unknown> {
  return {
    url,
    video: { backend, scale, overlays: false },
    window: CALIBRATION_WINDOW,
    // Every move of equal length takes equal time, so inputs land on schedule.
    pointer: { jitter: 0 },
    targets: CALIBRATION_TARGETS,
  };
}

/** The calibration take's scenario document, for the page at `url`. */
export function calibrationDocument(
  url: string,
  backend: GuiBackendName,
  scale: number,
): Record<string, unknown> {
  return {
    title: 'vidtk: calibration stage',
    ...common(url, backend, scale),
    hold: CALIBRATION_HOLD_S,
    steps: CALIBRATION_STEPS,
  };
}

/** The camera-off take's scenario document: constant motion only, filmed by no camera. */
export function overheadDocument(
  url: string,
  backend: GuiBackendName,
  scale: number,
): Record<string, unknown> {
  const document = common(url, backend, scale);
  return {
    title: 'vidtk: calibration stage, no camera',
    ...document,
    video: { ...(document.video as object), camera: { name: 'none' } },
    steps: [{ chapter: 'Constant motion', hold: OVERHEAD_HOLD_S }],
  };
}
