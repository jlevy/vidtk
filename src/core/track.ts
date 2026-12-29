/**
 * The GUI take format: a directory holding `track.jsonl`, the camera's frames under
 * `frames/`, and `receipt.json`. The track is JSON lines, one record a line, every record
 * with `t`, seconds on the take's one clock, and sorted by it. From Metabrowser's gui-demo
 * (`core/track.mjs`); the record shapes are now zod schemas, checked as a track is read.
 *
 * The clock is the page's own (`performance.timeOrigin + performance.now()`, as epoch
 * milliseconds), counted from the take's start. Input events and page frames are born on
 * it. A driver in another process and a camera on the wall clock are mapped onto it by
 * offsets measured at the take's start, which the `take` record keeps.
 *
 * Records, by `kind`:
 *
 * | Kind | Written by | Holds |
 * | --- | --- | --- |
 * | `take` | the take, first line | title, backend, window, seeds, the clock's epoch and offsets, tools |
 * | `step` | driver | a step's `begin` or `end`: its index, verb, and argument |
 * | `chapter`, `caption`, `zoom` | driver | a step's annotations, for the stage; `zoom` carries the target's rectangle |
 * | `target` | page helper | a named target's rectangle, the point pressed, and whether a press there reaches it |
 * | `sent` | driver | one input event as dispatched |
 * | `input` | page helper | one input event as the page saw it: its type, whether trusted, and for the pointer its place and the CSS cursor under it |
 * | `wait` | page helper | a wait's outcome, with the step's latency from its input |
 * | `page` | page helper | one page frame: DOM changes, whether a region moved, running animations, busy states shown |
 * | `region` | page helper | a named region's box, when it changes |
 * | `busy` | page helper | the busy selectors shown, when the set changes |
 * | `request` | page helper | one request the page made with `fetch`: its method, address, body hash, status, and how long it took |
 * | `text` | page helper | the visible text and title, for the hygiene scan |
 * | `frame` | camera | one captured frame: its file under `frames/` and its size |
 * | `title_bar` | camera | a still of the window's title bar, when a camera films it |
 * | `end` | the take, last line | whether every step and wait succeeded |
 */

import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { writeFileAtomic } from './fsutil.js';

export const TRACK_VERSION = 1;

const Rect = z.object({ x: z.number(), y: z.number(), w: z.number(), h: z.number() });
export type Rect = z.infer<typeof Rect>;

const base = { t: z.number() };
/**
 * The records the stage, render, and checks read, each with the fields they read. Every
 * schema is loose: a record keeps fields a later reader does not know.
 */
const KINDS = {
  take: z.looseObject({
    ...base,
    kind: z.literal('take'),
    title: z.string(),
    window: z.looseObject({
      width: z.number().positive(),
      height: z.number().positive(),
      scale: z.number().positive(),
    }),
    // Absent on a take made before it was recorded: those drew their overlays.
    overlays: z.boolean().optional(),
    busy_selectors: z.array(z.string()).optional(),
    captions: z.looseObject({ min_seconds: z.number().optional() }).optional(),
    title_bar_mark: z.object({ file: z.string(), height: z.number().positive() }).optional(),
  }),
  step: z.looseObject({
    ...base,
    kind: z.literal('step'),
    step: z.number().int(),
    phase: z.enum(['begin', 'end']),
    verb: z.string().optional(),
    argument: z.union([z.string(), z.number()]).optional(),
    label: z.string().optional(),
    hold: z.number().optional(),
    held_seconds: z.number().optional(),
  }),
  input: z.looseObject({
    ...base,
    kind: z.literal('input'),
    step: z.number().int().optional(),
    type: z.string(),
    trusted: z.boolean().optional(),
    x: z.number().optional(),
    y: z.number().optional(),
    cursor: z.string().optional(),
    key: z.string().optional(),
  }),
  sent: z.looseObject({
    ...base,
    kind: z.literal('sent'),
    step: z.number().int().optional(),
    type: z.string(),
    x: z.number().optional(),
    y: z.number().optional(),
    key: z.string().optional(),
  }),
  caption: z.looseObject({
    ...base,
    kind: z.literal('caption'),
    step: z.number().int(),
    text: z.string(),
  }),
  callout: z.looseObject({
    ...base,
    kind: z.literal('callout'),
    step: z.number().int(),
    out: z.literal(true).optional(),
    image: z.string().optional(),
    image_height: z.number().positive().optional(),
    eyebrow: z.string().optional(),
    wordmark: z.string().optional(),
    title: z.string().optional(),
    body: z.string().optional(),
    position: z.string().optional(),
    surface: z.string().optional(),
    size: z.string().optional(),
    radius: z.number().optional(),
    seconds: z.number().optional(),
    fade: z.number().optional(),
    fade_in: z.number().optional(),
    fade_out: z.number().optional(),
    persist: z.boolean().optional(),
  }),
  chapter: z.looseObject({ ...base, kind: z.literal('chapter'), title: z.string() }),
  zoom: z.looseObject({
    ...base,
    kind: z.literal('zoom'),
    out: z.literal(true).optional(),
    rect: Rect.optional(),
    scale: z.number().optional(),
  }),
  target: z.looseObject({
    ...base,
    kind: z.literal('target'),
    step: z.number().int(),
    name: z.string(),
    rect: Rect,
  }),
  frame: z.looseObject({
    ...base,
    kind: z.literal('frame'),
    file: z.string(),
    sha256: z.string().optional(),
    picture: z.string().optional(),
  }),
  title_bar: z.looseObject({
    ...base,
    kind: z.literal('title_bar'),
    file: z.string(),
    top: z.number(),
  }),
  wait: z.looseObject({
    ...base,
    kind: z.literal('wait'),
    step: z.number().int(),
    ok: z.boolean(),
    wait: z.string().nullable().optional(),
    verb: z.string().optional(),
    argument: z.union([z.string(), z.number()]).optional(),
    failing: z.array(z.string()).optional(),
    first_change_ms: z.number().nullable().optional(),
    ready_ms: z.number().nullable().optional(),
  }),
  busy: z.looseObject({
    ...base,
    kind: z.literal('busy'),
    busy: z.array(z.string()),
    where: z.array(z.string()).optional(),
  }),
  request: z.looseObject({
    ...base,
    kind: z.literal('request'),
    method: z.string(),
    url: z.string(),
    body: z.string(),
    status: z.number(),
    ms: z.number(),
  }),
  text: z.looseObject({
    ...base,
    kind: z.literal('text'),
    step: z.number().int(),
    when: z.string(),
    title: z.string(),
    text: z.string(),
  }),
  end: z.looseObject({ ...base, kind: z.literal('end'), ok: z.boolean().optional() }),
};
const Other = z.looseObject({ ...base, kind: z.string() });

type Kinds = typeof KINDS;
export type TrackKind = keyof Kinds;
export type RecordOf<K extends TrackKind> = z.infer<Kinds[K]>;
/** Any record: one of the kinds above, or another a reader passes over. */
export type TrackRecord = RecordOf<TrackKind> | z.infer<typeof Other>;

const isKnown = (kind: string): kind is TrackKind => Object.hasOwn(KINDS, kind);

/** Check one parsed line against its kind's schema; `where` names it in the error. */
export function trackRecord(value: unknown, where: string): TrackRecord {
  const kind = Other.safeParse(value);
  if (!kind.success) {
    throw new Error(`${where}: not a track record (${kind.error.issues[0]?.message ?? ''})`);
  }
  const schema = isKnown(kind.data.kind) ? KINDS[kind.data.kind] : Other;
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new Error(
      `${where}: a ${kind.data.kind} record: ${issue?.path.join('.') ?? ''} ${issue?.message ?? ''}`,
    );
  }
  return parsed.data;
}

/**
 * Collects a take's records in memory and writes them sorted, since they arrive unsorted:
 * the page's log is drained after each step and a camera's frames come as they are made.
 */
export class Track {
  readonly records: TrackRecord[] = [];

  /** @param epochMs the take's start on the page clock, epoch milliseconds */
  constructor(readonly epochMs: number) {}

  /** Seconds on the take clock for a page-clock time in epoch milliseconds. */
  at(epochMs: number): number {
    return (epochMs - this.epochMs) / 1000;
  }

  add(epochMs: number, kind: string, fields: Record<string, unknown> = {}): TrackRecord {
    const record = { t: Math.round(this.at(epochMs) * 1e6) / 1e6, kind, ...fields };
    this.records.push(record);
    return record;
  }

  /** The records in time order; records at one instant keep the order they were added in. */
  sorted(): TrackRecord[] {
    return this.records
      .map((record, index) => ({ record, index }))
      .sort((a, b) => a.record.t - b.record.t || a.index - b.index)
      .map(({ record }) => record);
  }

  /**
   * Write the track whole, the `take` record first, whatever came before the take's clock
   * started.
   */
  write(file: string, take: TrackRecord): void {
    const lines = [take, ...this.sorted()].map((record) => JSON.stringify(record));
    writeFileAtomic(file, `${lines.join('\n')}\n`);
  }
}

/** A take's track, every record checked against its kind's schema. */
export function readTrack(file: string): TrackRecord[] {
  return readFileSync(file, 'utf8')
    .split('\n')
    .map((line, index) => ({ line, index }))
    .filter(({ line }) => line !== '')
    .map(({ line, index }) => trackRecord(JSON.parse(line), `${file}:${index + 1}`));
}

/** The records of one kind, typed as that kind. */
export function ofKind<K extends TrackKind>(
  records: readonly TrackRecord[],
  kind: K,
): RecordOf<K>[] {
  return records.filter((record): record is RecordOf<K> => record.kind === kind);
}
