/**
 * src/core/pointer.ts and src/core/keys.ts: a seed reproduces a pointer path and a
 * different seed gives a different one, and the keys the driver can press. Ported from
 * gui-demo's `tests/determinism.test.mjs`; its `tests/cadence.test.mjs` became the pacing
 * tests in `tests/measure.test.ts`.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  KEY_NAMES,
  keyForCharacter,
  keyForName,
  PRESSABLE_CODES,
  SHIFT,
  TYPABLE_CHARACTERS,
} from '../src/core/keys.js';
import { difficultyBits, pointerMove, progress } from '../src/core/pointer.js';
import { Rng } from '../src/core/typing.js';

describe('pointerMove', () => {
  const from = { x: 10, y: 20 };
  const to = { x: 600, y: 300 };
  const move = (seed: number) => pointerMove(from, to, 24, new Rng(seed));

  it('the same seed gives the same path and timing', () => {
    assert.deepEqual(move(5), move(5));
  });

  it('different seeds give different paths', () => {
    assert.notDeepEqual(move(5).samples, move(6).samples);
  });

  it("ends exactly on the target, at the move's duration", () => {
    const m = move(5);
    const last = m.samples.at(-1);
    assert.deepEqual([last?.x, last?.y], [to.x, to.y]);
    assert.equal(last?.dt, m.duration);
  });

  it('sample times only move forward', () => {
    const { samples } = move(9);
    for (let i = 1; i < samples.length; i++) {
      assert.ok(samples[i]!.dt > samples[i - 1]!.dt);
    }
  });

  it('a farther move takes longer on average than a nearer one', () => {
    const mean = (distance: number): number => {
      let sum = 0;
      for (let seed = 0; seed < 50; seed++) {
        sum += pointerMove(from, { x: from.x + distance, y: from.y }, 24, new Rng(seed)).duration;
      }
      return sum / 50;
    };
    assert.ok(mean(800) > mean(80));
  });

  it('a move to where the pointer already is is one sample', () => {
    assert.equal(pointerMove(from, from, 24, new Rng(1)).samples.length, 1);
  });

  it('consumes the same draws whatever the distance, so later moves stay aligned', () => {
    const a = new Rng(4);
    const b = new Rng(4);
    pointerMove(from, from, 24, a);
    pointerMove(from, to, 24, b);
    assert.equal(a.random(), b.random());
  });
});

describe('pointer helpers', () => {
  it('difficulty grows with distance and shrinks with target width', () => {
    assert.ok(difficultyBits(500, 20) > difficultyBits(100, 20));
    assert.ok(difficultyBits(500, 20) > difficultyBits(500, 100));
  });
  it('progress runs from 0 to 1 and never goes backward', () => {
    assert.equal(progress(0), 0);
    assert.equal(progress(1), 1);
    let last = 0;
    for (let u = 0; u <= 1; u += 0.05) {
      assert.ok(progress(u) >= last);
      last = progress(u);
    }
  });
});

describe('keys', () => {
  it('types every printable ASCII character, with Shift where a US keyboard needs it', () => {
    for (const character of TYPABLE_CHARACTERS) {
      const key = keyForCharacter(character);
      assert.equal(key.text, character);
      assert.ok(PRESSABLE_CODES.includes(key.code), character);
    }
    assert.equal(keyForCharacter('A').modifiers, SHIFT);
    assert.equal(keyForCharacter('?').code, 'Slash');
    assert.equal(keyForCharacter('?').modifiers, SHIFT);
    assert.equal(keyForCharacter('a').modifiers, undefined);
  });

  it('refuses a character no US key types', () => {
    assert.throws(() => keyForCharacter('é'), /no key types/);
    assert.throws(() => keyForCharacter('\n'), /no key types/);
  });

  it('presses each named key, and a capital letter as its key alone', () => {
    for (const name of KEY_NAMES) {
      assert.ok(PRESSABLE_CODES.includes(keyForName(name).code), name);
    }
    assert.equal(keyForName('T').text, 't', 'a shortcut, not Shift+T');
    assert.throws(() => keyForName('Hyper'), /not a key the driver knows/);
  });

  it('lists each pressable code once, sorted', () => {
    assert.deepEqual([...new Set(PRESSABLE_CODES)].sort(), PRESSABLE_CODES);
  });
});
