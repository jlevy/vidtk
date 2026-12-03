/**
 * The stepping camera: the page's clock is virtual and stands still except when this camera
 * grants it one output frame's worth, and after each grant a screenshot is taken. The take
 * is therefore not in real time, and the camera is also the take's clock: the driver paces
 * input by frames granted, not by the machine's time.
 *
 * Ported from gui-demo's `backends/chrome/camera-virtual-time.mjs`, where it was the
 * research brief's option 2, kept for comparison. What gui-demo measured on Chrome 152 on
 * macOS set these choices:
 *
 * - The policy is `advance`. Under `pauseIfNetworkFetchesPending` a grant never expired on
 *   a page that keeps one request open for as long as it lives (an event stream).
 * - Animations must run on the main thread (`video.camera.main_thread_animations`). On the
 *   compositor they keep the machine's clock: a 180 ms slide was over, on the real clock,
 *   between one grant's screenshot and the next.
 * - Stock Chrome has no `HeadlessExperimental.beginFrame` on macOS, so a frame is whatever
 *   a screenshot finds, and the machine's time still passes while it is taken.
 */

import { createHash } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { CliError } from '../../core/errors.js';
import { writeFileAtomic } from '../../core/fsutil.js';
import type { Camera, CapturedFrame } from '../camera.js';
import { imageSize } from '../../core/frames.js';
import { frameFile } from './camera-screencast.js';
import type { ChromeSession } from './session.js';

/**
 * The bound on one grant and on one screenshot. A grant expired in 1 to 4 ms and a
 * screenshot of a 2400x1640 window took 80 to 150 ms in gui-demo; either taking this long
 * is a hang, and fails the take.
 */
const STEP_BOUND_MS = 10_000;
/** Extra frames for the helper's layout read and the DevTools response. */
const WAIT_RESPONSE_FRAMES = 4;
/** Longest timeout accepted by Node's scheduler. */
const MAX_TIMER_MS = 2 ** 31 - 1;

/**
 * Run every compositor stage before a frame is drawn, so a screenshot after a grant finds a
 * frame. Without it, on Chrome 152.0.7977.83 on macOS, a screenshot under paused virtual
 * time never answered after the first 0 to 3 grants, in 12 of 12 launches; with it, every
 * screenshot answered (vidtk, 2026-12-02). gui-demo's own Chrome session did not need it,
 * and vidtk's capture flags (src/render/chrome.ts) do.
 *
 * With it, Chrome's own device scale works under virtual time too, so this camera sets the
 * scale as the screencast does. gui-demo emulated the scale instead, to keep screenshots
 * coming; emulated, the mouse events Chrome sends after a layout change put the pointer at
 * half its place ((130, 17) for a pointer at (261, 34) at scale 2), so a tooltip drawn under
 * the pointer was taken down the moment it appeared, and the take's wait for it never held.
 */
const STEPPING_ARGS: readonly string[] = ['--run-all-compositor-stages-before-draw'];

/** Flags that keep animations and scrolling off the compositor, under virtual time. */
const MAIN_THREAD_ARGS: readonly string[] = [
  '--disable-threaded-animation',
  '--disable-threaded-scrolling',
  '--disable-checker-imaging',
  '--disable-image-animation-resync',
];

/** The stepping camera, a PNG a step at `fps` steps a virtual second. */
export function steppedCamera(options: {
  fps: number;
  mainThreadAnimations: boolean;
}): Camera<ChromeSession> {
  const stepMs = 1000 / options.fps;
  const frames: (CapturedFrame & { sha256: string })[] = [];
  let filming: ChromeSession | null = null;
  let stopListening: (() => void) | null = null;
  let framesDir = '';
  let steps = 0;
  let startEpoch = 0;
  let width = 0;
  let height = 0;
  let grantMs = 0;
  let shotMs = 0;
  let startedAt = 0;
  let expired: (() => void) | null = null;

  /** Grant one frame of virtual time, wait for it to run out, and photograph the page. */
  const step = async (): Promise<void> => {
    const session = filming;
    if (session === null) {
      throw new CliError('the stepping camera was asked for a frame after it stopped', 1);
    }
    const granted = performance.now();
    let bound: NodeJS.Timeout | undefined;
    const ran = new Promise<void>((resolve, reject) => {
      expired = resolve;
      bound = setTimeout(() => {
        reject(
          new CliError(
            `virtual time did not run ${stepMs.toFixed(1)} ms in ${STEP_BOUND_MS} ms`,
            1,
          ),
        );
      }, STEP_BOUND_MS);
    });
    try {
      await Promise.all([
        ran,
        session.call(
          'Emulation.setVirtualTimePolicy',
          { policy: 'advance', budget: stepMs },
          STEP_BOUND_MS,
        ),
      ]);
    } finally {
      clearTimeout(bound);
      expired = null;
    }
    const shot = performance.now();
    grantMs += shot - granted;
    const { data } = (await session.call(
      'Page.captureScreenshot',
      { format: 'png' },
      STEP_BOUND_MS,
    )) as { data: string };
    shotMs += performance.now() - shot;
    steps += 1;
    const image = Buffer.from(data, 'base64');
    if (frames.length === 0) {
      ({ width, height } = imageSize(image));
    }
    const index = frames.length;
    const file = frameFile(index, 'png');
    writeFileAtomic(join(framesDir, file), image);
    // On the page's own clock, which this camera keeps: no wall clock comes into it.
    const at = startEpoch + steps * stepMs;
    frames.push({
      index,
      wall_ms: at,
      received_ms: at,
      file,
      bytes: image.length,
      sha256: createHash('sha256').update(image).digest('hex'),
    });
  };

  return {
    name: options.mainThreadAnimations ? 'stepped-main-thread' : 'stepped',
    backend: 'chrome',
    realTime: false,
    chromeArgs: [...STEPPING_ARGS, ...(options.mainThreadAnimations ? MAIN_THREAD_ARGS : [])],
    async start(session, dir, driver) {
      framesDir = dir;
      startedAt = performance.now();
      mkdirSync(dir, { recursive: true });
      stopListening = session.on('Emulation.virtualTimeBudgetExpired', () => expired?.());
      await session.call('Emulation.setVirtualTimePolicy', { policy: 'pause' });
      filming = session;
      startEpoch = await driver.helper<number>('epoch()');
      driver.clock = {
        now: () => steps * stepMs,
        async sleepUntil(ms) {
          // Half a frame's slack, so a time that is a whole number of frames is not missed
          // by the rounding of 1000 / fps.
          while (steps * stepMs < ms - stepMs / 2) {
            await step();
          }
        },
        async until(start, pageBoundMs) {
          const frames = Math.ceil(pageBoundMs / stepMs) + WAIT_RESPONSE_FRAMES;
          const deadline = steps + frames;
          // A virtual frame can spend up to STEP_BOUND_MS on each of its two calls.
          const transportBoundMs = Math.min(2 * STEP_BOUND_MS * frames, MAX_TIMER_MS);
          const pending = start(transportBoundMs);
          const state = { settled: false };
          const mark = (): void => {
            state.settled = true;
          };
          pending.then(mark, mark);
          while (!state.settled && steps < deadline) {
            await step();
          }
          if (!state.settled) {
            throw new CliError(`page wait did not answer after ${frames} virtual frames`, 1);
          }
          return pending;
        },
        pageNow: () => startEpoch + steps * stepMs,
      };
      await step();
    },
    async stop() {
      const session = filming;
      filming = null;
      stopListening?.();
      const drift =
        session === null
          ? 0
          : (await session.evaluate<number>('window.__vidtk.epoch()')) -
            (startEpoch + steps * stepMs);
      return {
        frames,
        width,
        height,
        clock: 'page',
        stats: {
          steps,
          grant_ms_per_step: Math.round((grantMs / Math.max(steps, 1)) * 10) / 10,
          screenshot_ms_per_step: Math.round((shotMs / Math.max(steps, 1)) * 10) / 10,
          wall_seconds: Math.round(performance.now() - startedAt) / 1000,
          virtual_seconds: Math.round(steps * stepMs) / 1000,
          page_clock_drift_ms: Math.round(drift * 1000) / 1000,
        },
      };
    },
  };
}
