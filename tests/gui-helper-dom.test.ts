/**
 * The page helper (src/core/helper.ts) run in process against a small stand-in document:
 * boxes are given, not laid out, and the test drives its frames, so this checks the
 * helper's own logic (which element a target names, whether a press at its point reaches
 * it, what it logs, when a wait resolves), and the GUI end-to-end test checks it in Chrome.
 */

import assert from 'node:assert/strict';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { type HelperConfig, installPageHelper, type PageHelper } from '../src/core/helper.js';

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** An element with a given box, text, attributes, and children. */
class FakeElement {
  parentElement: FakeElement | null = null;
  children: FakeElement[] = [];
  style = { cursor: 'pointer', userSelect: 'none', overflowX: 'visible', overflowY: 'visible' };
  constructor(
    readonly tagName: string,
    readonly classes: string[],
    readonly box: Box,
    readonly textContent = '',
    readonly attributes: Record<string, string> = {},
  ) {}
  get id(): string {
    return this.attributes.id ?? '';
  }
  get className(): string {
    return this.classes.join(' ');
  }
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
  getBoundingClientRect(): Box & { right: number; bottom: number } {
    return {
      ...this.box,
      right: this.box.left + this.box.width,
      bottom: this.box.top + this.box.height,
    };
  }
  scrollIntoView(): void {
    // Already in view.
  }
  contains(other: FakeElement | null): boolean {
    for (let at = other; at !== null; at = at.parentElement) {
      if (at === this) {
        return true;
      }
    }
    return false;
  }
  /** The selectors this stand-in understands: a tag, `.class`, `#id`, `[attr]`, or `[role="x"]`. */
  matches(selector: string): boolean {
    return selector.split(',').some((one) => {
      const s = one.trim();
      const role = /^\[role="(.+)"\]$/.exec(s);
      if (role) {
        return this.attributes.role === role[1];
      }
      const attribute = /^\[([\w-]+)\]$/.exec(s);
      if (attribute) {
        return this.getAttribute(attribute[1] ?? '') !== null;
      }
      if (s.startsWith('.')) {
        return this.classes.includes(s.slice(1));
      }
      if (s.startsWith('#')) {
        return this.id === s.slice(1);
      }
      return this.tagName.toLowerCase() === s.toLowerCase();
    });
  }
  closest(selector: string): FakeElement | null {
    return this.matches(selector) ? this : (this.parentElement?.closest(selector) ?? null);
  }
  querySelectorAll(selector: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.matches(selector) ? [child] : []),
      ...child.querySelectorAll(selector),
    ]);
  }
  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  checkVisibility(): boolean {
    return true;
  }
}

const box = (left: number, top: number, width: number, height: number): Box => ({
  left,
  top,
  width,
  height,
});

// A nav with two links, a dialog whose buttons are named by role, and an overlay that
// covers the second link.
const about = new FakeElement('A', ['link'], box(10, 10, 60, 20), 'About');
const notes = new FakeElement('A', ['link'], box(80, 10, 60, 20), 'Notes');
const save = new FakeElement('BUTTON', [], box(10, 100, 50, 20), 'ignored', {
  role: 'button',
  'aria-label': 'Save',
});
const cancel = new FakeElement('BUTTON', [], box(70, 100, 50, 20), 'Cancel', { role: 'button' });
const overlay = new FakeElement('DIV', ['overlay'], box(80, 10, 60, 20));
const spinner = new FakeElement('DIV', ['spinner'], box(0, 200, 10, 10), ' loading  rows ');
const root = new FakeElement('BODY', [], box(0, 0, 800, 600)).add(
  new FakeElement('NAV', [], box(0, 0, 800, 40)).add(about, notes),
  new FakeElement('DIV', [], box(0, 90, 800, 40), '', { id: 'dialog' }).add(save, cancel),
  overlay,
  new FakeElement('DIV', [], box(0, 190, 800, 30), '', { id: 'row-7' }).add(spinner),
);
/** What `elementFromPoint` answers: the last element whose box holds the point. */
const topAt = (x: number, y: number): FakeElement | null => {
  let found: FakeElement | null = null;
  const visit = (element: FakeElement): void => {
    const b = element.box;
    if (x >= b.left && x <= b.left + b.width && y >= b.top && y <= b.top + b.height) {
      found = element;
    }
    element.children.forEach(visit);
  };
  visit(root);
  return found;
};

class FakeMouseEvent {
  constructor(
    readonly clientX: number,
    readonly clientY: number,
    readonly timeStamp: number,
    readonly target: FakeElement | null = null,
    readonly isTrusted = true,
  ) {}
}
class FakeKeyboardEvent {
  constructor(
    readonly key: string,
    readonly timeStamp: number,
    readonly isTrusted = true,
  ) {}
}

/** The frame callback the helper asked for last, and what the page is animating. */
let nextFrame: ((time: number) => void) | undefined;
const animations: {
  playState: string;
  effect: { getComputedTiming: () => { endTime: number } };
}[] = [];
let mutate: (count: number) => void = () => undefined;
/** Run the page's next `count` frames. */
const frames = (count: number): void => {
  for (let i = 0; i < count; i += 1) {
    const next = nextFrame;
    nextFrame = undefined;
    assert.ok(next, 'the helper asked for a frame');
    next(performance.now());
  }
};

const listeners = new Map<string, (event: unknown) => void>();
const answered: { url: string; init?: { method?: string; body?: unknown } }[] = [];
const page = {
  addEventListener: (type: string, listener: (event: unknown) => void) => {
    listeners.set(type, listener);
  },
  // As a browser's fetch: any input with a string form, a request by its url.
  fetch: (input: unknown, init?: { method?: string; body?: unknown }) => {
    const url =
      typeof input === 'object' && input !== null && 'url' in input
        ? String(input.url)
        : String(input);
    answered.push({ url, ...(init === undefined ? {} : { init }) });
    const status = url.endsWith('missing') ? 404 : url.endsWith('opaque') ? 0 : 200;
    return Promise.resolve({ status });
  },
  /** Reports at once: the stand-in's layout is done when it is asked. */
  ResizeObserver: class {
    constructor(private readonly done: () => void) {}
    observe(): void {
      this.done();
    }
    disconnect(): void {
      // Nothing to stop.
    }
  },
};
const CONFIG: HelperConfig = {
  targets: {
    nav: { selector: '.link', text: '$1' },
    second: { selector: '.link', nth: '$1' },
    first: '.link',
    button: { within: '#dialog', role: 'button', name: '$1' },
    covered: { selector: '.link', text: 'Notes', under: '.overlay' },
    corner: { selector: '.link', text: 'About', at: [0, 0] },
  },
  waits: {
    ready: { present: ['#dialog'] },
    gone: { absent: ['.overlay'] },
    heading: { text: [['#dialog', '$1']] },
    hidden: { absent_visible: ['.spinner'] },
  },
  regions: { row: '#row-7' },
  busy: ['.spinner'],
  reading: [],
  stillFrames: 4,
};

const saved: Record<string, unknown> = {};
const GLOBALS = {
  window: page,
  document: {
    title: 'Notes',
    body: { innerText: 'About Notes' },
    querySelector: (s: string) => root.querySelector(s),
    querySelectorAll: (s: string) => root.querySelectorAll(s),
    elementFromPoint: topAt,
    documentElement: root,
    getAnimations: () => animations,
  },
  location: { origin: 'http://127.0.0.1:8123' },
  navigator: { onLine: true },
  innerWidth: 800,
  innerHeight: 600,
  Element: FakeElement,
  MouseEvent: FakeMouseEvent,
  KeyboardEvent: FakeKeyboardEvent,
  Node: { TEXT_NODE: 3 },
  getComputedStyle: (element: FakeElement) => element.style,
  requestAnimationFrame: (callback: (time: number) => void) => {
    nextFrame = callback;
    return 1;
  },
  MutationObserver: class {
    constructor(changed: (records: unknown[]) => void) {
      mutate = (count) => {
        changed(Array.from({ length: count }));
      };
    }
    observe(): void {
      // The test reports changes through `mutate`.
    }
  },
};

let helper: PageHelper;
beforeAll(() => {
  for (const [name, value] of Object.entries(GLOBALS)) {
    saved[name] = (globalThis as Record<string, unknown>)[name];
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
  installPageHelper(CONFIG);
  helper = (page as unknown as { __vidtk: PageHelper }).__vidtk;
});
afterAll(() => {
  for (const [name, value] of Object.entries(saved)) {
    Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
  }
});

describe('finding a target', () => {
  it('fills $1 into a selector’s text filter, matching text without case or padding', () => {
    const found = helper.locate('nav', ['notes']);
    assert.ok(found.found);
    assert.deepEqual(found.rect, { x: 80, y: 10, w: 60, h: 20 });
    assert.deepEqual(found.point, { x: 110, y: 20 });
  });

  it('takes the nth match, the first for a plain selector, and none past the end', () => {
    const second = helper.locate('second', ['2']);
    assert.ok(second.found);
    assert.equal(second.rect.x, 80);
    const first = helper.locate('first', []);
    assert.ok(first.found);
    assert.equal(first.rect.x, 10);
    assert.deepEqual(helper.locate('second', ['3']), { found: false });
    assert.deepEqual(helper.locate('nowhere', []), { found: false });
  });

  it('names a role inside a scope by its aria-label, else its text', () => {
    const named = helper.locate('button', ['save']);
    const texted = helper.locate('button', ['Cancel']);
    assert.ok(named.found && texted.found);
    assert.equal(named.rect.x, 10);
    assert.equal(texted.rect.x, 70);
    assert.deepEqual(helper.locate('button', ['ignored']), { found: false });
  });

  it('says whether a press reaches the target, or a layer the map says takes its input', () => {
    const plain = helper.locate('nav', ['Notes']);
    const under = helper.locate('covered', []);
    const reached = helper.locate('nav', ['About']);
    assert.ok(plain.found && under.found && reached.found);
    assert.equal(plain.hit, false, 'the overlay is over Notes');
    assert.equal(under.hit, false, 'the overlay does not contain the link');
    assert.equal(reached.hit, true);
    assert.equal(reached.cursor, 'pointer');
  });

  it('presses where the map says in the box', () => {
    const corner = helper.locate('corner', []);
    assert.ok(corner.found);
    assert.deepEqual(corner.point, { x: 10, y: 10 });
  });
});

describe('what the helper logs', () => {
  it('logs each input with its place or key, and counts presses, not moves', () => {
    const before = helper.mark();
    listeners.get('mousemove')?.(new FakeMouseEvent(20, 20, 5, about));
    listeners.get('mousedown')?.(new FakeMouseEvent(20, 20, 6, about));
    listeners.get('keydown')?.(new FakeKeyboardEvent('Enter', 7, false));
    const { inputs } = helper.drain();
    assert.equal(helper.mark() - before, 2);
    assert.deepEqual(
      inputs.map(({ type, x, y, cursor, key, trusted }) => ({ type, x, y, cursor, key, trusted })),
      [
        { type: 'mousemove', x: 20, y: 20, cursor: 'pointer', key: undefined, trusted: true },
        { type: 'mousedown', x: 20, y: 20, cursor: 'pointer', key: undefined, trusted: true },
        {
          type: 'keydown',
          x: undefined,
          y: undefined,
          cursor: undefined,
          key: 'Enter',
          trusted: false,
        },
      ],
    );
    assert.equal(helper.drain().inputs.length, 0, 'a drain empties the log');
  });

  it('logs the page’s requests once each ends: method, address on its origin, body hash', async () => {
    const fetch = (page as unknown as { fetch: (url: string, init?: object) => Promise<unknown> })
      .fetch;
    await fetch('http://127.0.0.1:8123/api/list');
    await fetch('/api/search', { method: 'post', body: 'q=zoom' });
    await fetch('/api/search', { method: 'post', body: 'q=zoom' });
    await fetch('https://elsewhere.example/missing');
    const { fetches } = helper.drain();
    assert.deepEqual(
      fetches.map(({ method, url, status }) => [method, url, status]),
      [
        ['GET', '/api/list', 200],
        ['POST', '/api/search', 200],
        ['POST', '/api/search', 200],
        ['GET', 'https://elsewhere.example/missing', 404],
      ],
    );
    assert.equal(fetches[1]?.body, fetches[2]?.body);
    assert.notEqual(fetches[1]?.body, '');
    assert.equal(answered.length, 4, 'every request still reaches the page’s own fetch');
  });

  it('passes on and logs every input fetch takes: a Location, an anchor, a foreign Request', async () => {
    const fetch = (
      page as unknown as { fetch: (input: unknown, init?: object) => Promise<unknown> }
    ).fetch;
    const before = answered.length;
    const stringy = (href: string): object => ({ href, toString: () => href });
    // A Request from another frame is no `instanceof Request` in this one.
    const foreign = { url: 'http://127.0.0.1:8123/api/save', method: 'put' };
    await fetch(stringy('http://127.0.0.1:8123/page'));
    await fetch(stringy('https://elsewhere.example/doc'));
    await fetch(foreign);
    assert.equal(answered.length - before, 3, 'each reached the page’s own fetch');
    assert.deepEqual(
      helper.drain().fetches.map(({ method, url }) => [method, url]),
      [
        ['GET', '/page'],
        ['GET', 'https://elsewhere.example/doc'],
        ['PUT', '/api/save'],
      ],
    );
  });

  it('logs an opaque response, whose status is 0, once it ends', async () => {
    const fetch = (
      page as unknown as { fetch: (input: unknown, init?: object) => Promise<unknown> }
    ).fetch;
    await fetch('https://cdn.example/opaque', { mode: 'no-cors' });
    await fetch('/after');
    assert.deepEqual(
      helper.drain().fetches.map(({ url, status }) => [url, status]),
      [
        ['https://cdn.example/opaque', 0],
        ['/after', 200],
      ],
    );
    assert.deepEqual(helper.drain().fetches, [], 'and never again');
  });

  it('reports a busy state a person could see, and the page’s title and text', () => {
    assert.deepEqual(helper.state().busy, ['.spinner']);
    assert.deepEqual(helper.visibleText(), { title: 'Notes', text: 'About Notes' });
  });
});

describe('frames and waits', () => {
  it('resolves a wait once it holds through still frames, and says what failed at the bound', async () => {
    const ready = helper.wait('ready', [], -1, 60_000);
    frames(CONFIG.stillFrames);
    const held = await ready;
    assert.equal(held.ok, true);
    assert.equal(held.frames, CONFIG.stillFrames);
    const failed = await Promise.all(
      [
        helper.wait('gone', [], -1, 0),
        helper.wait('heading', ['Preferences'], -1, 0),
        helper.wait('hidden', [], -1, 0),
        helper.wait('nope', [], -1, 0),
        helper.wait('settled', [], -1, 0),
      ].map(async (result) => {
        frames(1);
        return result;
      }),
    );
    assert.deepEqual(
      failed.map((result) => [result.ok, result.failing]),
      [
        [false, ['still present: .overlay']],
        [false, ['no "preferences" in: #dialog']],
        [false, ['still shown: .spinner']],
        [false, ['no wait named nope']],
        [false, ['nothing has changed since the input']],
      ],
    );
  });

  it('settles after a change once the page is still, counting the change', async () => {
    const settled = helper.wait('settled', [], -1, 60_000);
    mutate(3);
    frames(1 + CONFIG.stillFrames);
    const result = await settled;
    assert.equal(result.ok, true);
    assert.notEqual(result.first_change, null);
    assert.equal(result.frames, 1 + CONFIG.stillFrames);
  });

  it('counts a finite animation as change and an endless one as not, and logs moves and busy', () => {
    helper.drain();
    animations.push({
      playState: 'running',
      effect: { getComputedTiming: () => ({ endTime: 300 }) },
    });
    assert.equal(helper.state().animating, 1);
    animations[0]!.effect.getComputedTiming = () => ({ endTime: Number.POSITIVE_INFINITY });
    assert.equal(helper.state().animating, 0);
    animations.length = 0;
    const row = root.querySelector('#row-7')!;
    row.box.top = 230;
    frames(1);
    const { frames: read, regions } = helper.drain();
    assert.deepEqual(
      read.map(({ moved, busy, mutations }) => ({ moved, busy, mutations })),
      [{ moved: true, busy: 1, mutations: 0 }],
    );
    assert.deepEqual(regions.at(-1), {
      t: regions.at(-1)?.t,
      name: 'row',
      box: { x: 0, y: 230, w: 800, h: 30 },
    });
  });

  it('logs which busy element shows, by its row and text', () => {
    // The busy log starts on the first frame that shows one, which an earlier test read.
    const shownAt = helper.state().frames;
    assert.ok(shownAt > 0);
    spinner.box.width = 0;
    frames(1);
    spinner.box.width = 10;
    frames(1);
    const { busy } = helper.drain();
    assert.deepEqual(
      busy.map((entry) => [entry.busy, entry.where]),
      [
        [[], []],
        [['.spinner'], ['.spinner spinner [row-7] loading rows']],
      ],
    );
  });

  it('reads how far the wall clock is ahead of the page clock', () => {
    assert.ok(Math.abs(helper.wallAhead()) < 1000);
  });
});
