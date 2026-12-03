/**
 * Measure a GUI take from its frames: place each step from the track, decode the kept
 * frames (src/measure/decode.ts), analyse them (src/measure/analyse.ts), and give the
 * result as the `metrics.json` document `vidtk audit` writes beside the take.
 *
 * A step's anchor, the zero of its latencies, is the first input it sent that is not a
 * pointer move: a click's press, a key, a wheel turn. A click's pointer travels first, and
 * what it passes over is not the click's response; the page helper counts its own times
 * from the first press too (src/core/helper.ts). A hover sends only pointer moves, and
 * counts from the first; a step that sent nothing counts from its beginning.
 *
 * The page's own times for a step (the wait record's `first_change_ms`, `ready_ms`, and
 * `still_ms`) count from the input the page saw, which the wait record places: it was
 * written when the wait resolved, `still_ms` after that input. They are moved onto the
 * step's anchor so the frames' times and the page's read side by side.
 *
 * The track names no region for a step yet, so every step is measured over the whole
 * frame; the analysis takes a region when a scenario can name one. The metrics judge
 * nothing: no check fails on them.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { imageSize } from '../core/frames.js';
import { ofKind, type TrackRecord } from '../core/track.js';
import {
  type Analysis,
  analyseFrames,
  type AnchorKind,
  DEFAULT_PARAMETERS,
  type MeasureParameters,
  type PageTimes,
  type StepWindow,
} from './analyse.js';
import { analysisGrid, decodeFrames, type FrameFile } from './decode.js';

/** The version of the `metrics.json` document; a reader refuses any other. */
export const METRICS_VERSION = 1;

/** The file `vidtk audit` writes beside a take's track. */
export const METRICS_FILE = 'metrics.json';

export interface Metrics extends Analysis {
  kind: 'vidtk.metrics';
  metrics_version: typeof METRICS_VERSION;
  title: string | null;
  backend: string | null;
  camera: string | null;
  /** The frames measured, and the grid they were decoded to. */
  frames: number;
  grid: { width: number; height: number; cell_css: number };
  parameters: MeasureParameters;
}

const round1 = (value: number): number => Math.round(value * 10) / 10;

const numberAt = (record: unknown, ...path: string[]): number | null => {
  let value: unknown = record;
  for (const key of path) {
    value = (value as Record<string, unknown> | null | undefined)?.[key];
  }
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
};

/** The pointer's own input, which a step's anchor passes over. */
const POINTER_MOVE = 'mouseMoved';

/** Each step's window, anchor, and the page's own times for it, from the track. */
export function stepWindows(records: readonly TrackRecord[]): StepWindow[] {
  const end = Math.max(...records.map((record) => record.t)) * 1000;
  const begins = ofKind(records, 'step').filter((record) => record.phase === 'begin');
  const ends = new Map(
    ofKind(records, 'step')
      .filter((record) => record.phase === 'end')
      .map((record) => [record.step, record.t * 1000]),
  );
  const waits = new Map(ofKind(records, 'wait').map((record) => [record.step, record]));
  const sent = ofKind(records, 'sent');
  return begins.map((begin, index): StepWindow => {
    const from = begin.t * 1000;
    const next = begins[index + 1];
    const to = ends.get(begin.step) ?? (next === undefined ? end : next.t * 1000);
    const inStep = sent.filter((event) => event.t * 1000 >= from && event.t * 1000 < to);
    const input = inStep.find((event) => event.type !== POINTER_MOVE);
    const pointer = inStep[0];
    const [anchor, anchorMs]: [AnchorKind, number] =
      input !== undefined
        ? ['input', input.t * 1000]
        : pointer !== undefined
          ? ['pointer', pointer.t * 1000]
          : ['begin', from];
    const wait = waits.get(begin.step);
    const stillMs = numberAt(wait, 'still_ms');
    // The input the page counted from: the wait resolved `still_ms` after it.
    const pageInput = wait === undefined || stillMs === null ? null : wait.t * 1000 - stillMs;
    const onAnchor = (key: string): number | null => {
      const value = numberAt(wait, key);
      return pageInput === null || value === null ? null : round1(pageInput + value - anchorMs);
    };
    const page: PageTimes | null =
      pageInput === null
        ? null
        : {
            first_change_ms: onAnchor('first_change_ms'),
            ready_ms: onAnchor('ready_ms'),
            still_ms: onAnchor('still_ms'),
          };
    return {
      step: begin.step,
      label: `${begin.verb ?? ''} ${String(begin.argument ?? '')}`.trim(),
      anchor,
      anchor_ms: anchorMs,
      end_ms: to,
      page_still_at_ms: wait?.ok === true ? wait.t * 1000 : null,
      page,
      region: null,
    };
  });
}

/**
 * Measure a take from its directory and its track's records, or null when the track has
 * no frames. `parameters` default to the analysis core's constants.
 */
export function measureTake(
  takeDir: string,
  records: readonly TrackRecord[],
  parameters: MeasureParameters = DEFAULT_PARAMETERS,
): Metrics | null {
  const frames: FrameFile[] = ofKind(records, 'frame').map((frame) => ({
    file: frame.file,
    t_ms: frame.t * 1000,
    index: numberAt(frame, 'index'),
  }));
  const first = frames[0];
  if (first === undefined) {
    return null;
  }
  const take = records.find((record) => record.kind === 'take');
  const cssWidth = numberAt(take, 'window', 'width');
  const cameraWidth = numberAt(take, 'camera', 'width');
  const cameraHeight = numberAt(take, 'camera', 'height');
  const device =
    cameraWidth !== null && cameraWidth > 0 && cameraHeight !== null && cameraHeight > 0
      ? { width: cameraWidth, height: cameraHeight }
      : imageSize(readFileSync(join(takeDir, 'frames', first.file)));
  const devicePerCss =
    cssWidth !== null && cssWidth > 0
      ? device.width / cssWidth
      : (numberAt(take, 'window', 'scale') ?? 1);
  const grid = analysisGrid(device, devicePerCss, frames.length);
  const sequence = decodeFrames(takeDir, frames, grid);
  const about = take as
    { title?: unknown; backend?: unknown; camera?: { name?: unknown } } | undefined;
  const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
  return {
    kind: 'vidtk.metrics',
    metrics_version: METRICS_VERSION,
    title: text(about?.title),
    backend: text(about?.backend),
    camera: text(about?.camera?.name),
    frames: frames.length,
    grid,
    parameters,
    ...analyseFrames(sequence, stepWindows(records), parameters),
  };
}
