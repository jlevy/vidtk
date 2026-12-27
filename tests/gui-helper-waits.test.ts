/**
 * The page helper's waits (src/core/helper.ts), run in process with the page's frames
 * pumped by hand: each `requestAnimationFrame` callback runs when the test says, and a
 * ResizeObserver's first observation reads the frame at once, as a browser delivers it in
 * the same frame. The stand-in document parses a small CSS subset and refuses anything
 * else, as a browser's selector parser does, so a selector that is not CSS shows up here
 * the way it would in Chrome.
 */

import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'vitest';
import { type HelperConfig, installPageHelper, type PageHelper } from '../src/core/helper.js';

/** An element with attributes and children, always shown, in a fixed box. */
class FakeElement {
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  constructor(
    readonly attributes: Record<string, string> = {},
    readonly textContent = '',
  ) {}
  add(...children: FakeElement[]): this {
    for (const child of children) {
      child.parentElement = this;
      this.children.push(child);
    }
    return this;
  }
  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }
  getBoundingClientRect(): DOMRect {
    return { left: 0, top: 0, width: 10, height: 10, right: 10, bottom: 10 } as DOMRect;
  }
  checkVisibility(): boolean {
    return true;
  }
  scrollIntoView(): void {
    // In view.
  }
  contains(other: FakeElement | null): boolean {
    for (let at = other; at !== null; at = at.parentElement) {
      if (at === this) {
        return true;
      }
    }
    return false;
  }
  closest(selector: string): FakeElement | null {
    const match = matcher(selector);
    if (match(this)) {
      return this;
    }
    for (let at = this.parentElement; at !== null; at = at.parentElement) {
      if (match(at)) {
        return at;
      }
    }
    return null;
  }
  querySelectorAll(selector: string): FakeElement[] {
    const match = matcher(selector);
    const out: FakeElement[] = [];
    const visit = (element: FakeElement): void => {
      for (const child of element.children) {
        if (match(child)) {
          out.push(child);
        }
        visit(child);
      }
    };
    visit(this);
    return out;
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
}

/**
 * The selectors this stand-in parses: `#id`, or one attribute test `[name]`,
 * `[name=ident]`, `[name='value']`, or `[name="value"]`, a quoted value taking CSS escapes.
 * Anything else is a SyntaxError, as from a browser.
 */
function matcher(selector: string): (element: FakeElement) => boolean {
  const id = /^#([\w-]+)$/.exec(selector);
  if (id) {
    return (element) => element.attributes.id === id[1];
  }
  const attribute =
    /^\[([\w-]+)(?:=(?:([\w-]+)|'((?:[^'\\\n]|\\[\s\S])*)'|"((?:[^"\\\n]|\\[\s\S])*)"))?\]$/.exec(
      selector,
    );
  if (!attribute) {
    const error = new Error(`'${selector}' is not a valid selector`);
    error.name = 'SyntaxError';
    throw error;
  }
  const [, name, ident, single, double] = attribute;
  const quoted = single ?? double;
  const value =
    ident ??
    quoted?.replace(/\\([0-9a-fA-F]{1,6}) ?|\\([\s\S])/g, (_whole, hex?: string, char?: string) =>
      hex === undefined ? char! : String.fromCodePoint(parseInt(hex, 16)),
    );
  return (element) =>
    value === undefined
      ? Object.hasOwn(element.attributes, name!)
      : element.attributes[name!] === value;
}

interface Page {
  helper: PageHelper;
  /** Run the next `count` frames. */
  frames(count: number): void;
  /** Change the DOM, as the next frame will see. */
  mutate(target?: FakeElement): void;
}

let restore: (() => void) | null = null;
afterEach(() => {
  restore?.();
  restore = null;
});

/** A fresh page holding `root`'s elements, with the helper installed under `config`. */
function open(config: Partial<HelperConfig>, root: FakeElement): Page {
  let queue: FrameRequestCallback[] = [];
  let mutated: ((records: unknown[]) => void) | null = null;
  const page = {
    addEventListener: () => undefined,
    fetch: () => Promise.resolve({ status: 200 }),
    // A browser reports what a frame callback throws and runs the next frame.
    ResizeObserver: class {
      constructor(private readonly callback: () => void) {}
      observe(): void {
        try {
          this.callback();
        } catch {
          // Reported to the console; the page goes on.
        }
      }
      disconnect(): void {
        // Nothing to stop.
      }
    },
  };
  const globals: Record<string, unknown> = {
    window: page,
    document: {
      documentElement: root,
      querySelector: (s: string) => root.querySelector(s),
      querySelectorAll: (s: string) => root.querySelectorAll(s),
      getAnimations: () => [],
      elementFromPoint: () => null,
    },
    Element: FakeElement,
    location: { origin: 'http://127.0.0.1:8123' },
    navigator: { onLine: true },
    innerWidth: 800,
    innerHeight: 600,
    getComputedStyle: () => ({ overflowX: 'visible', overflowY: 'visible' }),
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      queue.push(callback);
      return queue.length;
    },
    MutationObserver: class {
      constructor(callback: (records: unknown[]) => void) {
        mutated = callback;
      }
      observe(): void {
        // The test calls `mutate`.
      }
    },
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, (globalThis as Record<string, unknown>)[name]]),
  );
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  restore = () => {
    for (const [name, value] of Object.entries(saved)) {
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
    }
  };
  installPageHelper({
    targets: {},
    waits: {},
    regions: {},
    busy: [],
    reading: [],
    stillFrames: 4,
    ...config,
  });
  return {
    helper: (page as unknown as { __vidtk: PageHelper }).__vidtk,
    frames(count) {
      for (let i = 0; i < count; i += 1) {
        const due = queue;
        queue = [];
        for (const callback of due) {
          callback(performance.now());
        }
      }
    },
    mutate(target) {
      mutated?.([target === undefined ? {} : { target }]);
    },
  };
}

/** Whether a promise has settled, after the microtasks queued so far. */
async function settled<T>(promise: Promise<T>): Promise<{ done: boolean; value?: T }> {
  const marker = Symbol('pending');
  const value = await Promise.race([promise, new Promise((r) => setTimeout(r, 0, marker))]);
  return value === marker ? { done: false } : { done: true, value: value as T };
}

/** Pump frames, a millisecond apart, until `promise` settles or `limit` frames pass. */
async function pump<T>(page: Page, promise: Promise<T>, limit: number): Promise<T | undefined> {
  for (let i = 0; i < limit; i += 1) {
    await new Promise((r) => setTimeout(r, 1));
    page.frames(1);
    const state = await settled(promise);
    if (state.done) {
      return state.value;
    }
  }
  return undefined;
}

const BOUND_MS = 10_000;

describe('a named wait', () => {
  it('fills an argument holding a quote or a line break into a quoted selector', async () => {
    const page = open(
      { waits: { open: { present: ["[data-open='$1']"], absent: ['[data-closed="$1"]'] } } },
      new FakeElement().add(new FakeElement({ 'data-open': 'Bob\'s "notes"\n.md' })),
    );
    const result = await pump(
      page,
      page.helper.wait('open', ['Bob\'s "notes"\n.md'], -1, BOUND_MS),
      20,
    );
    assert.ok(result?.ok, JSON.stringify(result));
  });

  it('fails at once, naming it, when the page refuses its selector', async () => {
    const page = open(
      { waits: { broken: { present: ['[data-open='] } } },
      new FakeElement().add(new FakeElement({ 'data-open': 'x' })),
    );
    const result = await pump(page, page.helper.wait('broken', [], -1, BOUND_MS), 3);
    assert.equal(result?.ok, false);
    assert.deepEqual(result.failing, ['invalid selector: [data-open=']);
  });

  it('fails every wait at once when a busy selector is no selector', async () => {
    const page = open({ busy: ['.spinner:('] }, new FakeElement());
    const result = await pump(page, page.helper.wait('still', [], -1, BOUND_MS), 3);
    assert.equal(result?.ok, false);
    assert.deepEqual(result.failing, ['invalid selector: .spinner:(']);
  });

  it('fails at its bound with what did not hold', async () => {
    const page = open({ waits: { open: { present: ['#missing'] } } }, new FakeElement());
    const result = await pump(page, page.helper.wait('open', [], -1, 20), 200);
    assert.equal(result?.ok, false);
    assert.deepEqual(result.failing, ['not present: #missing']);
  });

  it('is never one an object inherits', async () => {
    const page = open({}, new FakeElement());
    const result = await pump(page, page.helper.wait('constructor', [], -1, 20), 200);
    assert.equal(result?.ok, false);
    assert.deepEqual(result.failing, ['no wait named constructor']);
  });
});

describe('the built-in waits', () => {
  it('settled waits for a change, then for stillFrames quiet frames', async () => {
    const page = open({}, new FakeElement());
    const waiting = page.helper.wait('settled', [], -1, BOUND_MS);
    assert.equal(await pump(page, waiting, 10), undefined, 'nothing has changed yet');
    page.mutate();
    const result = await pump(page, waiting, 10);
    assert.ok(result?.ok, JSON.stringify(result));
    assert.ok(result.first_change !== null && result.ready !== undefined);
    assert.ok(result.ready! >= result.first_change, 'ready is when the stillness began');
  });

  it('still resolves after stillFrames quiet frames, and a change starts the count again', async () => {
    const page = open({}, new FakeElement());
    const waiting = page.helper.wait('still', [], -1, BOUND_MS);
    await pump(page, waiting, 2);
    page.mutate();
    assert.equal(await pump(page, waiting, 3), undefined, 'the change reset the count');
    const result = await pump(page, waiting, 5);
    assert.ok(result?.ok, JSON.stringify(result));
  });

  it('ignores mutations inside ambient live widgets while still resetting on page changes', async () => {
    const meter = new FakeElement({ id: 'live-meter' });
    const bar = new FakeElement({ id: 'live-bar' });
    const main = new FakeElement({ id: 'main' });
    const root = new FakeElement().add(meter.add(bar), main);
    const page = open({ ambient: ['#live-meter'] }, root);
    const waiting = page.helper.wait('still', [], -1, BOUND_MS);
    for (let i = 0; i < 4; i += 1) {
      page.mutate(bar);
      await new Promise((r) => setTimeout(r, 1));
      page.frames(1);
    }
    const result = await settled(waiting);
    assert.equal(result.done, true);
    assert.ok(result.value?.ok, JSON.stringify(result.value));

    const waitingAfterMain = page.helper.wait('still', [], -1, BOUND_MS);
    await pump(page, waitingAfterMain, 2);
    page.mutate(main);
    assert.equal(await pump(page, waitingAfterMain, 3), undefined, 'non-ambient mutation resets');
    const final = await pump(page, waitingAfterMain, 5);
    assert.ok(final?.ok, JSON.stringify(final));
  });
});

describe('a target', () => {
  it('fills its arguments into within and role as well as the name', () => {
    const save = new FakeElement({ role: 'button', 'aria-label': 'Save' });
    const page = open(
      { targets: { save: { role: '$2', name: 'Save', within: "[data-panel='$1']" } } },
      new FakeElement().add(new FakeElement({ 'data-panel': "Bob's" }).add(save)),
    );
    const found = page.helper.locate('save', ["Bob's", 'button']);
    assert.equal(found.found, true);
  });

  it('is never one an object inherits', () => {
    const page = open({}, new FakeElement());
    assert.deepEqual(page.helper.locate('constructor', []), { found: false });
  });
});
