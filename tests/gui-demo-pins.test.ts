/**
 * vidtk's GUI core draws what Metabrowser's gui-demo drew. `tests/fixtures/gui-demo/pins.json`
 * holds inputs and gui-demo's own outputs for them (`scripts/pin-gui-demo.ts` made it from
 * the export it names); each input here goes through vidtk's port and must give the same
 * output, so a port that moves a pointer sample, a stage state, an event time, a composed
 * stage, or a cadence fails.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { stepCadence } from '../src/core/cadence.js';
import { composeStage } from '../src/core/composition.js';
import {
  cursorAt,
  eventTimes,
  LOOK,
  type StageData,
  type StageState,
  stageSize,
  stateAt,
} from '../src/core/overlays.js';
import { pointerMove, progress } from '../src/core/pointer.js';
import { trackRecord } from '../src/core/track.js';
import { Rng } from '../src/core/typing.js';

interface Point {
  x: number;
  y: number;
}
interface MoveCase {
  from: Point;
  to: Point;
  width: number;
  seed: number;
  move: unknown;
}
interface TakeInput {
  records: Record<string, unknown>[];
  files: Record<string, string>;
  options: { overlays?: boolean };
}
interface Pins {
  core_sha256: string;
  rng: { seed: number; random: number[]; gauss: number[] }[];
  progress: { u: number; value: number }[];
  moves: MoveCase[];
  chain: unknown[];
  stages: {
    name: string;
    stage: Omit<StageData, 'look'>;
    states: { t: number; state: StageState }[];
    events: Record<string, number[]>;
    size: unknown;
    still: unknown;
  }[];
  takes: { input: TakeInput; stage: unknown }[];
  cadence: { records: Record<string, unknown>[]; result: unknown };
}

const pins = JSON.parse(
  readFileSync(join(import.meta.dirname, 'fixtures/gui-demo/pins.json'), 'utf8'),
) as Pins;

const scratch = mkdtempSync(join(tmpdir(), 'vidtk-pins-'));
afterAll(() => {
  rmSync(scratch, { recursive: true, force: true });
});

describe('the port of gui-demo', () => {
  it('draws the same random numbers', () => {
    for (const { seed, random, gauss } of pins.rng) {
      const rng = new Rng(seed);
      assert.deepEqual(
        random.map(() => rng.random()),
        random,
      );
      assert.deepEqual(
        gauss.map(() => rng.gauss()),
        gauss,
      );
    }
  });

  it('eases a move the same way', () => {
    for (const { u, value } of pins.progress) {
      assert.equal(progress(u), value);
    }
  });

  it('moves the pointer along the same path at the same times', () => {
    for (const { from, to, width, seed, move } of pins.moves) {
      assert.deepEqual(pointerMove(from, to, width, new Rng(seed)), move);
    }
    const shared = new Rng(9);
    assert.deepEqual(
      pins.moves.map(({ from, to, width }) => pointerMove(from, to, width, shared)),
      pins.chain,
      'moves sharing a generator leave it where gui-demo did',
    );
  });

  it('draws the same stage state at every time', () => {
    for (const { name, stage, states } of pins.stages) {
      const data: StageData = { ...stage, look: LOOK };
      for (const { t, state } of states) {
        // The original model still named the cursor while the zoom clipped it entirely.
        // Its raw motion is pinned separately from the visible state.
        assert.deepEqual(cursorAt(data, t), state.cursor);
        const expected = t >= 2.2 && t < 2.6 ? { ...state, cursor: null } : state;
        assert.deepEqual(stateAt(data, t), expected, `${name} at ${String(t)}`);
      }
    }
  });

  it('asks for a frame at the same event times, at the same size', () => {
    for (const { name, stage, events, size, still } of pins.stages) {
      const data: StageData = { ...stage, look: LOOK };
      for (const [fps, times] of Object.entries(events)) {
        // At 2.21 the clipped hand changes to an I-beam. In the bare case no other
        // overlay changes on that frame; the reference renderer drew the same pixels twice.
        const clipped = Math.ceil(2.21 * Number(fps)) / Number(fps);
        const expected = name === 'bare framed' ? times.filter((t) => t !== clipped) : times;
        assert.deepEqual(eventTimes(data, Number(fps)), expected, `${name} at ${fps} fps`);
      }
      assert.deepEqual(stageSize(data), size, name);
      assert.deepEqual(stageSize(data, { still: true }), still, name);
    }
  });

  it('composes the same stage from a take', () => {
    for (const [index, { input, stage }] of pins.takes.entries()) {
      const dir = join(scratch, `take-${String(index)}`);
      mkdirSync(join(dir, 'frames'), { recursive: true });
      for (const [name, text] of Object.entries(input.files)) {
        writeFileSync(join(dir, 'frames', name), text);
      }
      writeFileSync(
        join(dir, 'track.jsonl'),
        `${input.records.map((record) => JSON.stringify(record)).join('\n')}\n`,
      );
      const { look, ...composed } = composeStage(dir, input.options);
      assert.deepEqual(composed, stage, `take ${String(index)}`);
      assert.deepEqual(look, LOOK, 'with no restyling, the look is the constant');
    }
  });

  it('measures the same cadence', () => {
    const records = pins.cadence.records.map((record, line) =>
      trackRecord(record, `line ${String(line)}`),
    );
    assert.deepEqual(stepCadence(records), pins.cadence.result);
  });
});
