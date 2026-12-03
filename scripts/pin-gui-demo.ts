/**
 * Pin vidtk's GUI core to the code it was ported from: run Metabrowser's gui-demo modules
 * on fixed inputs and print the inputs with gui-demo's outputs as JSON.
 * `tests/gui-demo-pins.test.ts` replays every input through vidtk's port and requires the
 * same output, so a port that changes a pointer path, a stage state, a composed stage, or
 * a cadence fails.
 *
 *   node dist/scripts/pin-gui-demo.js <gui-demo dir> > tests/fixtures/gui-demo/pins.json
 *
 * `<gui-demo dir>` is an export of Metabrowser's `explorations/gui-demo`; the output
 * records a digest of the core files it ran, so a pin names the code that made it. The
 * inputs are made here, from seeded generators, so they need nothing but the export.
 * Composed takes carry no zoom: a zoom decodes frames with ffmpeg, which the unit tests
 * do not have, and the GUI end-to-end test covers it.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileAtomic } from '../src/core/fsutil.js';

/** The gui-demo modules a pin runs, and what each must export. */
interface Pointer {
  Rng: new (seed: number) => { random(): number; gauss(): number };
  progress(u: number): number;
  pointerMove(
    from: { x: number; y: number },
    to: { x: number; y: number },
    width: number,
    rng: { random(): number; gauss(): number },
  ): unknown;
}
interface Overlays {
  stateAt(stage: unknown, t: number): unknown;
  eventTimes(stage: unknown, fps: number): number[];
  stageSize(stage: unknown, options?: { still?: boolean }): unknown;
}
interface Composition {
  composeStage(takeDir: string, options?: { overlays?: boolean }): unknown;
}
interface Cadence {
  slideCadence(records: unknown[]): unknown;
}

const CORE = ['pointer.mjs', 'typing.mjs', 'overlays.mjs', 'composition.mjs', 'track.mjs'];

async function load<T>(dir: string, file: string): Promise<T> {
  return (await import(pathToFileURL(join(dir, 'core', file)).href)) as T;
}

/** A take's track and its frame files' bytes, as a pin stores them. */
export interface TakeInput {
  records: Record<string, unknown>[];
  files: Record<string, string>;
  options: { overlays?: boolean };
}

function writeTake(root: string, take: TakeInput): string {
  const dir = mkdtempSync(join(root, 'take-'));
  mkdirSync(join(dir, 'frames'));
  for (const [name, text] of Object.entries(take.files)) {
    writeFileAtomic(join(dir, 'frames', name), text);
  }
  writeFileAtomic(
    join(dir, 'track.jsonl'),
    `${take.records.map((record) => JSON.stringify(record)).join('\n')}\n`,
  );
  return dir;
}

/** A take with every kind of record composition reads, its times from a seeded draw. */
function richTake(
  rng: { random(): number },
  pointer: Pointer,
  overlays: boolean | undefined,
): TakeInput {
  const window = { width: 320, height: 200, scale: 2 };
  const records: Record<string, unknown>[] = [
    {
      t: 0,
      kind: 'take',
      title: 'Pinned',
      window,
      captions: { min_seconds: 1.5 },
      ...(overlays === undefined ? {} : { overlays }),
    },
  ];
  const files: Record<string, string> = {};
  // Frames: every 50 ms or so, some repeating an earlier picture, as a blinking caret does.
  let t = -0.05;
  for (let index = 0; index < 60; index += 1) {
    const file = `${String(index).padStart(4, '0')}.jpeg`;
    const picture = rng.random() < 0.3 ? 'repeat' : `picture-${String(Math.floor(index / 3))}`;
    files[file] = picture;
    records.push({ t: Number(t.toFixed(4)), kind: 'frame', file });
    t += 0.03 + rng.random() * 0.04;
  }
  // Steps: a hover, a click, a key, typing, and a chapter and caption on the way.
  let at = { x: 100, y: 80 };
  const steps = [
    { verb: 'hover', argument: 'menu', to: { x: 40, y: 30 } },
    { verb: 'click', argument: 'item(2)', to: { x: 210, y: 140 } },
    { verb: 'key', argument: 'T', to: null },
    { verb: 'key', argument: 'Q', to: null },
    { verb: 'type', argument: 'hi', to: null },
  ];
  let now = 0.4;
  steps.forEach((step, index) => {
    records.push({
      t: now,
      kind: 'step',
      phase: 'begin',
      step: index,
      verb: step.verb,
      argument: step.argument,
    });
    if (index === 0) {
      records.push({ t: now, kind: 'chapter', title: 'Menus' });
      records.push({ t: now, kind: 'caption', step: index, text: 'Hover for the menu.' });
    }
    if (index === 2) {
      records.push({ t: now, kind: 'chapter', title: 'Keys' });
      records.push({ t: now, kind: 'caption', step: index, text: 'A key press.' });
    }
    if (step.to !== null) {
      const move = pointer.pointerMove(at, step.to, 24, new pointer.Rng(index + 3)) as {
        samples: { dt: number; x: number; y: number }[];
      };
      records.push({
        t: now,
        kind: 'target',
        step: index,
        name: step.argument,
        rect: { x: step.to.x - 12, y: step.to.y - 8, w: 24, h: 16 },
      });
      for (const sample of move.samples) {
        records.push({
          t: Number((now + sample.dt).toFixed(4)),
          kind: 'input',
          type: 'mousemove',
          x: sample.x,
          y: sample.y,
          cursor: step.verb === 'click' ? 'pointer' : 'default',
        });
      }
      now += (move.samples.at(-1)?.dt ?? 0) + 0.05;
      at = step.to;
      if (step.verb === 'click') {
        records.push({
          t: now,
          kind: 'input',
          type: 'mousedown',
          x: at.x,
          y: at.y,
          cursor: 'pointer',
        });
        records.push({
          t: now + 0.08,
          kind: 'input',
          type: 'mouseup',
          x: at.x,
          y: at.y,
          cursor: 'pointer',
        });
      }
    } else if (step.verb === 'key' && step.argument === 'T') {
      records.push({ t: now + 0.02, kind: 'input', type: 'keydown', key: 't' });
    } else if (step.verb === 'type') {
      records.push({ t: now + 0.05, kind: 'input', type: 'keydown', key: 'h' });
      records.push({ t: now + 0.15, kind: 'input', type: 'keydown', key: 'i' });
    }
    now += 0.3 + rng.random() * 0.2;
    records.push({ t: now, kind: 'step', phase: 'end', step: index });
    now += 0.05;
  });
  if (overlays === false) {
    // A window camera's title-bar stills: the first from before the clock, one mid-take.
    files['bar-0.png'] = 'bar-0';
    files['bar-1.png'] = 'bar-1';
    records.push({ t: -0.2, kind: 'title_bar', top: 28, file: 'bar-0.png' });
    records.push({ t: 1.3, kind: 'title_bar', top: 28, file: 'bar-1.png' });
  }
  records.push({ t: Math.max(now, t) + 0.5, kind: 'end' });
  return { records, files, options: overlays === undefined ? {} : { overlays: !overlays } };
}

/** A stage with every overlay the stage draws, for `stateAt` and `eventTimes`. */
function richStage(
  pointer: Pointer,
  withFrame: boolean,
  overlays: boolean,
): Record<string, unknown> {
  const move = pointer.pointerMove(
    { x: 20, y: 30 },
    { x: 300, y: 170 },
    20,
    new pointer.Rng(11),
  ) as {
    samples: { dt: number; x: number; y: number }[];
  };
  return {
    title: 'Stage',
    overlays,
    window: { width: 320, height: 200, scale: 2 },
    duration: 3.2,
    frames: [
      { t: 0, file: 'a', content: 0 },
      { t: 0.7, file: 'b', content: 1 },
      { t: 1.1, file: 'c', content: 0 },
      { t: 1.6, file: 'd', content: 3, damage: { x: 10, y: 10, w: 40, h: 20 } },
      { t: 1.9, file: 'e', content: 4, damage: { x: 250, y: 150, w: 30, h: 30 } },
      { t: 2.5, file: 'f', content: 5 },
    ],
    pointer: [
      ...move.samples.map((s) => ({ t: 0.2 + s.dt, x: s.x, y: s.y, cursor: 'default' })),
      { t: 2.2, x: 120, y: 60, cursor: 'pointer' },
      { t: 2.21, x: 121.3, y: 61.7, cursor: 'text' },
    ],
    clicks: [
      { t: 1.2, x: 300, y: 170 },
      { t: 2.3, x: 121, y: 62 },
    ],
    keys: [
      { t: 0.9, label: 'T' },
      { t: 1.3, label: 'Enter' },
    ],
    captions: [
      { t0: 0.3, t1: 1.4, text: 'First' },
      { t0: 1.4, t1: 3.0, text: 'Second' },
    ],
    zooms: [{ t0: 1.5, t1: 2.4, rect: { x: 200, y: 120, w: 100, h: 60 }, scale: 1.8 }],
    chapters: [
      { t: 0, title: 'One' },
      { t: 1.5, title: 'Two' },
    ],
    targets: [],
    ...(withFrame
      ? {
          windowFrame: {
            top: 28,
            bars: [
              { t: 0, file: 'bar0' },
              { t: 1.7, file: 'bar1' },
            ],
          },
        }
      : {}),
  };
}

async function main(): Promise<void> {
  const dir = process.argv[2];
  if (dir === undefined) {
    process.stderr.write('usage: pin-gui-demo <gui-demo dir>\n');
    process.exit(2);
  }
  const root = resolve(dir);
  const pointer = await load<Pointer>(root, 'pointer.mjs');
  const overlays = await load<Overlays>(root, 'overlays.mjs');
  const composition = await load<Composition>(root, 'composition.mjs');
  const cadence = await load<Cadence>(root, 'cadence.mjs');
  const digest = createHash('sha256');
  for (const file of CORE) {
    digest.update(readFileSync(join(root, 'core', file)));
  }

  const rng = [1, 7, 21].map((seed) => {
    const r = new pointer.Rng(seed);
    return {
      seed,
      random: [1, 2, 3, 4, 5, 6].map(() => r.random()),
      gauss: [1, 2, 3].map(() => r.gauss()),
    };
  });
  const progress = [0, 0.1, 0.25, 0.5, 0.75, 0.9, 1].map((u) => ({
    u,
    value: pointer.progress(u),
  }));
  const moveCases = [
    { from: { x: 10, y: 20 }, to: { x: 600, y: 300 }, width: 24, seed: 5 },
    { from: { x: 600, y: 300 }, to: { x: 590, y: 310 }, width: 24, seed: 6 },
    { from: { x: 0, y: 0 }, to: { x: 1200, y: 820 }, width: 8, seed: 7 },
    { from: { x: 50, y: 50 }, to: { x: 50, y: 50 }, width: 24, seed: 1 },
    { from: { x: 300, y: 400 }, to: { x: 80, y: 60 }, width: 120, seed: 42 },
  ];
  const moves = moveCases.map((input) => ({
    ...input,
    move: pointer.pointerMove(input.from, input.to, input.width, new pointer.Rng(input.seed)),
  }));
  // Moves that share one generator, as a take's do: each must leave it where gui-demo did.
  const shared = new pointer.Rng(9);
  const chain = moveCases.map((input) =>
    pointer.pointerMove(input.from, input.to, input.width, shared),
  );

  const stages = [
    { name: 'overlays', stage: richStage(pointer, false, true) },
    { name: 'bare framed', stage: richStage(pointer, true, false) },
    { name: 'framed', stage: richStage(pointer, true, true) },
  ].map(({ name, stage }) => {
    const duration = stage.duration as number;
    const times = Array.from({ length: Math.round(duration * 30) + 1 }, (_, i) => i / 30);
    return {
      name,
      stage,
      states: times.map((t) => ({ t, state: overlays.stateAt(stage, t) })),
      events: { 60: overlays.eventTimes(stage, 60), 25: overlays.eventTimes(stage, 25) },
      size: overlays.stageSize(stage),
      still: overlays.stageSize(stage, { still: true }),
    };
  });

  const scratch = mkdtempSync(join(tmpdir(), 'vidtk-pin-'));
  try {
    const takes = [undefined, true, false].map((filmed, index) => {
      const input = richTake(new pointer.Rng(100 + index), pointer, filmed);
      return { input, stage: composition.composeStage(writeTake(scratch, input), input.options) };
    });
    const frame = (t: number, i: number): Record<string, unknown> => ({
      t,
      kind: 'frame',
      file: `${String(i)}.jpeg`,
    });
    const cadenceRecords = [
      { t: 0, kind: 'take', title: 'Cadence', window: { width: 100, height: 80, scale: 1 } },
      { t: 1, kind: 'step', step: 0, phase: 'begin', label: 'hide' },
      ...Array.from({ length: 14 }, (_, i) => frame(1 + i * 0.016 + (i === 5 ? 0.04 : 0), i)),
      { t: 2, kind: 'step', step: 1, phase: 'begin', label: 'show' },
      ...Array.from({ length: 6 }, (_, i) => frame(2.01 + i * 0.033, 14 + i)),
      { t: 3, kind: 'end', ok: true },
    ];
    const pins = {
      source: 'Metabrowser explorations/gui-demo (exported 2026-12-01)',
      core_sha256: digest.digest('hex'),
      rng,
      progress,
      moves,
      chain,
      stages,
      takes,
      cadence: { records: cadenceRecords, result: cadence.slideCadence(cadenceRecords) },
    };
    process.stdout.write(`${JSON.stringify(pins)}\n`);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

await main();
