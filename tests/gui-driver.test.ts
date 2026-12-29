/**
 * src/backends/chrome/driver.ts against a recording transport: the driver speaks only the
 * transport seam's methods, presses only the codes `PRESSABLE_CODES` lists, and a seed
 * reproduces its input. Real Chrome runs it in the GUI end-to-end test.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import type { Clock } from '../src/backends/camera.js';
import { Driver, profiles } from '../src/backends/chrome/driver.js';
import type { Transport, TransportCalls, TransportMethod } from '../src/backends/transport.js';
import { PRESSABLE_CODES } from '../src/core/keys.js';
import type { TargetMap } from '../src/scenario/gui.js';

interface Call {
  method: TransportMethod;
  params: Record<string, unknown>;
}

/** A transport that records every call and answers the helper as a quiet page would. */
function recorder(): { transport: Transport; calls: Call[]; evaluated: string[] } {
  const calls: Call[] = [];
  const evaluated: string[] = [];
  let stale = false;
  const transport: Transport = {
    send<M extends TransportMethod>(
      method: M,
      params: TransportCalls[M]['params'],
    ): Promise<TransportCalls[M]['result']> {
      calls.push({ method, params: params as unknown as Record<string, unknown> });
      if (method === 'Page.navigate') {
        stale = false;
      }
      return Promise.resolve({ data: '' } as TransportCalls[M]['result']);
    },
    evaluate<T>(expression: string): Promise<T> {
      evaluated.push(expression);
      const answer = (): unknown => {
        if (expression === 'window.__vidtk_stale = true') {
          stale = true;
          return true;
        }
        if (expression === 'window.__vidtk_stale !== true') {
          return !stale;
        }
        if (expression.startsWith('typeof window.__vidtk')) {
          return expression.includes('__vidtk_stale') ? !stale : true;
        }
        const call = expression.replace('window.__vidtk.', '');
        if (call.startsWith('locate(')) {
          return {
            found: true,
            rect: { x: 100, y: 50, w: 80, h: 24 },
            point: { x: 140, y: 62 },
            hit: true,
            scrolled: false,
            cursor: 'pointer',
          };
        }
        if (call.startsWith('wait(')) {
          return { ok: true, input: 1, first_change: 2, ready: 3, resolved: 4, frames: 4 };
        }
        if (call === 'drain()') {
          return { inputs: [], frames: [], regions: [], busy: [], fetches: [] };
        }
        return 0; // mark(), epoch(), wallAhead()
      };
      return Promise.resolve(answer() as T);
    },
  };
  return { transport, calls, evaluated };
}

/** A clock that never sleeps: time jumps to whatever is waited for. */
function instantClock(): Clock {
  let now = 0;
  return {
    now: () => now,
    sleepUntil: (ms) => {
      now = Math.max(now, ms);
      return Promise.resolve();
    },
    until: (start, pageBoundMs) => start(pageBoundMs),
    pageNow: () => 1_000_000 + now,
  };
}

const MAP: TargetMap = {
  opened: [],
  targets: { button: '#b' },
  waits: {},
  regions: {},
  busy: [],
  reading: [],
  ambient: [],
};

function driver(seed = 1): { driver: Driver; calls: Call[]; evaluated: string[] } {
  const { transport, calls, evaluated } = recorder();
  const p = profiles({
    pointer: { fitts_a: 0.12, fitts_b: 0.13, jitter: 0.12, bow: 0.06 },
    typing: { wpm: 220, jitter: 0.3 },
  });
  const made = new Driver(transport, {
    map: MAP,
    pointer: { seed, profile: p.pointer },
    typing: { seed, profile: p.typing },
    waitBoundMs: 20_000,
    stillFrames: 4,
  });
  made.clock = instantClock();
  return { driver: made, calls, evaluated };
}

/** Run a short scenario's worth of input and return what was sent. */
async function script(seed: number): Promise<Call[]> {
  const { driver: d, calls } = driver(seed);
  await d.install();
  await d.open('http://127.0.0.1:1/');
  await d.park({ x: 600, y: 400 });
  await d.hover(await d.locate('button'));
  await d.press();
  await d.type('Hi, you!');
  await d.pauseBeforeEnter();
  await d.key('Enter');
  await d.key('Escape');
  await d.scroll({ x: 300, y: 300 }, 200);
  await d.wait('settled', await d.mark());
  return calls;
}

describe('the driver', () => {
  it('installs the helper with the map and the still frames', async () => {
    const calls = await script(1);
    const install = calls[0];
    assert.equal(install?.method, 'Page.addScriptToEvaluateOnNewDocument');
    const source = String(install.params.source);
    assert.match(source, /"targets":\{"button":"#b"\}/);
    assert.match(source, /"stillFrames":4/);
  });

  it('sends only the methods the transport seam lists', async () => {
    const methods = new Set((await script(1)).map((call) => call.method));
    assert.deepEqual([...methods].sort(), [
      'Input.dispatchKeyEvent',
      'Input.dispatchMouseEvent',
      'Page.addScriptToEvaluateOnNewDocument',
      'Page.navigate',
    ]);
  });

  it('presses only codes PRESSABLE_CODES lists, Shift where a US key needs it', async () => {
    const keys = (await script(1)).filter((call) => call.method === 'Input.dispatchKeyEvent');
    for (const key of keys) {
      assert.ok(PRESSABLE_CODES.includes(String(key.params.code)), String(key.params.code));
    }
    const downs = keys.filter((key) => key.params.type !== 'keyUp');
    assert.equal(downs[0]?.params.key, 'H');
    assert.equal(downs[0].params.modifiers, 8);
    assert.equal(downs.find((key) => key.params.key === '!')?.params.modifiers, 8);
    // A key that types nothing goes down raw, and no key comes up with text.
    assert.equal(downs.find((key) => key.params.key === 'Escape')?.params.type, 'rawKeyDown');
    assert.ok(
      keys.filter((key) => key.params.type === 'keyUp').every((key) => !('text' in key.params)),
    );
  });

  it('ends a move on the target and presses there', async () => {
    const mouse = (await script(1)).filter((call) => call.method === 'Input.dispatchMouseEvent');
    const pressed = mouse.find((call) => call.params.type === 'mousePressed');
    assert.deepEqual([pressed?.params.x, pressed?.params.y], [140, 62]);
    const wheel = mouse.filter((call) => call.params.type === 'mouseWheel');
    assert.equal(
      wheel.reduce((sum, call) => sum + Number(call.params.deltaY), 0),
      200,
      'the wheel turns the whole distance asked for',
    );
  });

  it('a seed reproduces its input, and another seed moves differently', async () => {
    assert.deepEqual(await script(5), await script(5));
    const moves = async (seed: number): Promise<unknown[]> =>
      (await script(seed))
        .filter((call) => call.params.type === 'mouseMoved')
        .map((call) => [call.params.x, call.params.y]);
    assert.notDeepEqual(await moves(5), await moves(6));
  });

  it('logs each event it sends on the page clock, and drains the log once', async () => {
    const { driver: d } = driver();
    await d.park({ x: 1, y: 2 });
    await d.key('Tab');
    const first = await d.drain();
    assert.deepEqual(
      first.sent.map((sent) => sent.type),
      ['mouseMoved', 'keyDown', 'keyUp'],
    );
    assert.ok(first.sent.every((sent) => sent.at >= 1_000_000));
    assert.equal((await d.drain()).sent.length, 0);
  });

  it('passes the wait bound to the helper', async () => {
    const { driver: d, evaluated } = driver();
    await d.wait('row(docs)', 7);
    assert.ok(evaluated.includes('window.__vidtk.wait("row", ["docs"], 7, 20000)'));
  });

  it('holds and releases Shift clearing the modifier bit on keyUp, and scrolls smoothly over duration', async () => {
    const { driver: d, calls } = driver();
    await d.keyDown('Shift');
    await d.keyUp('Shift');
    await d.scroll({ x: 300, y: 300 }, 320, 1.0);
    const keys = calls.filter((call) => call.method === 'Input.dispatchKeyEvent');
    assert.equal(keys.length, 2);
    assert.equal(keys[0]!.params.type, 'rawKeyDown');
    assert.equal(keys[0]!.params.code, 'ShiftLeft');
    assert.equal(keys[0]!.params.modifiers, 8);
    assert.equal(keys[1]!.params.type, 'keyUp');
    assert.equal(keys[1]!.params.code, 'ShiftLeft');
    assert.equal(keys[1]!.params.modifiers, 0);
    const wheel = calls.filter(
      (call) => call.method === 'Input.dispatchMouseEvent' && call.params.type === 'mouseWheel',
    );
    assert.ok(wheel.length >= 20, `expected smooth wheel ticks, got ${wheel.length}`);
    assert.equal(
      wheel.reduce((sum, call) => sum + Number(call.params.deltaY), 0),
      320,
    );
  });

  it('reopens a url through about:blank with a stale-document guard', async () => {
    const { driver: d, calls, evaluated } = driver();
    await d.reopen('http://127.0.0.1:1/#home');
    const navigations = calls
      .filter((call) => call.method === 'Page.navigate')
      .map((call) => call.params.url);
    assert.deepEqual(navigations, ['about:blank', 'http://127.0.0.1:1/#home']);
    assert.ok(evaluated.includes('window.__vidtk_stale = true'));
    assert.ok(evaluated.includes('window.__vidtk_stale !== true'));
    assert.ok(
      evaluated.includes("typeof window.__vidtk === 'object' && window.__vidtk_stale !== true"),
    );
  });
});
