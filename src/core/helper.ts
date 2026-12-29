/**
 * The page helper: injected at document start by the GUI driver, in no product build. It
 * turns a named target into a rectangle and a point to press, answers waits from the
 * readiness signals the page already has, and logs what the page saw (input events and
 * per-frame state), all on the page's own clock. From Metabrowser's gui-demo
 * (`core/helper.js`). Since then it fills arguments into every string of a target, quotes
 * them for either kind of CSS string, fails a wait at once on a selector the page refuses,
 * and logs every request the page's `fetch` takes.
 *
 * `installPageHelper` runs in the page, not in Node: the driver injects its source,
 * `(${installPageHelper})(config)`, so it must be self-contained, referring to nothing
 * outside its own body but the page's globals. Its API is `window.__vidtk` (`PageHelper`).
 *
 * Every time is in milliseconds since the Unix epoch, `performance.timeOrigin +
 * performance.now()`, so a driver in another process can put its own events and a camera's
 * frames on the same clock. An input event's time is its `timeStamp`, when the browser
 * made the event, not when a handler ran, unless that is later than the handler's own time:
 * under virtual time (the stepping camera) `timeStamp` stays on the machine's clock while
 * `performance.now()` is virtual, and the inputs of a 16 s take came out 15 to 49 s after
 * they were handled. No event is made after it is handled, so the earlier of the two is
 * when it happened on either clock.
 *
 * Each frame is read once, after that frame's style and layout and before it paints: the
 * frame's `requestAnimationFrame` callback creates a ResizeObserver on the document
 * element, whose first observation is delivered in the same frame's rendering steps,
 * after layout. The reads force no layout, and what they see is what the frame paints.
 */

import type { TargetMap } from '../scenario/gui.js';

/** The target map as loaded, and how many still frames resolve a wait. */
export interface HelperConfig {
  targets: TargetMap['targets'];
  waits: TargetMap['waits'];
  regions: TargetMap['regions'];
  busy: string[];
  reading: string[];
  ambient?: string[];
  stillFrames: number;
}

/** A target as the helper finds it; times and places are the page's. */
export type Located =
  | { found: false }
  | {
      found: true;
      rect: { x: number; y: number; w: number; h: number };
      point: { x: number; y: number };
      /** Whether a press at `point` reaches the target and not something over it. */
      hit: boolean;
      scrolled: boolean;
      cursor: string;
    };

/** A wait's outcome; times are epoch milliseconds on the page clock. */
export interface WaitResult {
  ok: boolean;
  input: number | null;
  first_change: number | null;
  ready?: number | null;
  resolved: number;
  frames: number;
  failing?: string[];
}

export interface SeenInput {
  type: string;
  t: number;
  seen: number;
  trusted: boolean;
  x?: number;
  y?: number;
  cursor?: string;
  key?: string;
}

export interface PageFrame {
  t: number;
  read: number;
  mutations: number;
  moved: boolean;
  animating: number;
  busy: number;
}

export interface Drained {
  inputs: SeenInput[];
  frames: PageFrame[];
  regions: {
    t: number;
    name: string;
    box: { x: number; y: number; w: number; h: number } | null;
  }[];
  busy: { t: number; busy: string[]; where: string[] }[];
  fetches: { t: number; method: string; url: string; body: string; status: number; ms: number }[];
}

/** `window.__vidtk`: what the driver calls in the page. */
export interface PageHelper {
  epoch(): number;
  locate(name: string, args: string[]): Located;
  wait(name: string, args: string[], mark: number, boundMs: number): Promise<WaitResult>;
  wallAhead(): number;
  /** The number of presses, releases, and wheel turns seen so far. */
  mark(): number;
  /** Everything logged since the last drain. */
  drain(): Drained;
  /** What a viewer could read now, for the hygiene scan. */
  visibleText(): { title: string; text: string };
  state(): { busy: string[]; animating: number; frames: number; online: boolean };
}

/** Install `window.__vidtk` once in this document. Runs in the page. */
export function installPageHelper(config: HelperConfig): void {
  const host = window as unknown as { __vidtk?: PageHelper };
  if (host.__vidtk !== undefined) {
    return;
  }
  const NativeResizeObserver = window.ResizeObserver as typeof ResizeObserver | undefined;
  const epoch = (): number => performance.timeOrigin + performance.now();
  /** @param timeStamp a time on the page's timeline */
  const toEpoch = (timeStamp: number): number => performance.timeOrigin + timeStamp;

  // --------------------------------------------------------------------------- targets

  /**
   * An argument going inside a quoted CSS string, single- or double-quoted: each quote and
   * backslash escaped, and each line break written as its code point, since a CSS string
   * cannot hold one raw.
   */
  const quoted = (value: string): string =>
    value
      .replace(/["'\\]/g, '\\$&')
      .replace(/[\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `);
  /** `$1`, `$2`, ... in any string of a target or wait, as `checkScenario` counts them. */
  const fill = (text: string, args: string[], how: (value: string) => string): string =>
    text.replace(/\$(\d+)/g, (_whole, n: string) => how(args[Number(n) - 1] ?? ''));
  /** The map's own entry, never one an object inherits, such as `constructor`. */
  const own = <T>(table: Record<string, T>, name: string): T | undefined =>
    Object.hasOwn(table, name) ? table[name] : undefined;

  // The map's busy, reading, and region selectors that the page's parser refused: each
  // matches nothing, and every wait fails at once naming it, rather than running to its
  // bound. A wait's own selector that the parser refuses fails that wait the same way.
  const invalid = new Set<string>();
  /** Every match of `selector`, or none when the parser refuses it, which `bad` records. */
  const queryAll = (selector: string, bad: Set<string> = invalid): Element[] => {
    try {
      return [...document.querySelectorAll(selector)];
    } catch {
      bad.add(selector);
      return [];
    }
  };
  /** The first match of `selector`, or null when the parser refuses it, which `bad` records. */
  const query = (selector: string, bad: Set<string> = invalid): Element | null => {
    try {
      return document.querySelector(selector);
    } catch {
      bad.add(selector);
      return null;
    }
  };

  function find(name: string, args: string[]): Element | null {
    const spec = own(config.targets, name);
    if (spec === undefined) {
      return null;
    }
    // A target's selector the page refuses is an error the driver reports at once.
    if (typeof spec === 'string') {
      return document.querySelector(fill(spec, args, quoted));
    }
    if ('selector' in spec) {
      const text = spec.text === undefined ? null : fill(spec.text, args, String).toLowerCase();
      const all = [...document.querySelectorAll(fill(spec.selector, args, quoted))].filter(
        (element) => text === null || element.textContent.trim().toLowerCase() === text,
      );
      const nth = spec.nth === undefined ? 1 : Number(fill(spec.nth, args, String));
      return all[nth - 1] ?? null;
    }
    const scope = document.querySelector(fill(spec.within, args, quoted));
    const wanted = fill(spec.name, args, String).toLowerCase();
    const role = fill(spec.role, args, quoted);
    for (const element of scope?.querySelectorAll(`[role="${role}"]`) ?? []) {
      const label = (element.getAttribute('aria-label') ?? element.textContent).trim();
      if (label.toLowerCase() === wanted) {
        return element;
      }
    }
    return null;
  }

  /**
   * The pointer a person would see at a point: the computed `cursor`, with `auto` read as
   * a browser reads it, an I-beam over a text field or selectable text and an arrow
   * elsewhere.
   */
  function cursorAt(x: number, y: number, target: EventTarget | null): string {
    if (!(target instanceof Element)) {
      return 'default';
    }
    const style = getComputedStyle(target);
    if (style.cursor !== 'auto') {
      return style.cursor;
    }
    if (target.matches('textarea, input:not([type]), input[type=text], input[type=search]')) {
      return 'text';
    }
    if (style.userSelect !== 'none') {
      // Not every web view has it; one without finds no word under the pointer.
      const caretAt = (document as Partial<Pick<Document, 'caretPositionFromPoint'>>)
        .caretPositionFromPoint;
      const caret = caretAt?.call(document, x, y);
      const node = caret?.offsetNode;
      if (node?.nodeType === Node.TEXT_NODE) {
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const box of range.getClientRects()) {
          if (x >= box.left && x <= box.right && y >= box.top && y <= box.bottom) {
            return 'text';
          }
        }
      }
    }
    return 'default';
  }

  /**
   * A target's rectangle and the point to press, after scrolling it into view. `hit` says
   * whether a press at the point would reach the target and not something over it.
   */
  function locate(name: string, args: string[]): Located {
    const element = find(name, args);
    if (element === null) {
      return { found: false };
    }
    const before = element.getBoundingClientRect();
    element.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
    const box = element.getBoundingClientRect();
    // Where in the rectangle to press: its middle, unless the map says.
    const spec = own(config.targets, name);
    const at = (typeof spec === 'object' ? spec.at : undefined) ?? [0.5, 0.5];
    const x = Math.round(box.left + box.width * at[0]);
    const y = Math.round(box.top + box.height * at[1]);
    const top = document.elementFromPoint(x, y);
    // A layer that takes the target's input (`under` in the map) counts as the target.
    const under =
      typeof spec === 'object' && 'under' in spec && spec.under !== undefined
        ? fill(spec.under, args, quoted)
        : undefined;
    const reaches =
      top !== null &&
      (top === element ||
        element.contains(top) ||
        (under !== undefined && top.closest(under)?.contains(element) === true));
    return {
      found: true,
      rect: { x: box.left, y: box.top, w: box.width, h: box.height },
      point: { x, y },
      hit: reaches,
      scrolled: before.top !== box.top || before.left !== box.left,
      cursor: cursorAt(x, y, top),
    };
  }

  // ------------------------------------------------------------------------ input seen

  let inputs: SeenInput[] = [];
  // Presses, releases, and wheel turns, numbered as they are seen: what a wait is counted
  // from. `mark` gives the number so far, and a wait names the first one after its mark.
  const discrete: { t: number; seen: number }[] = [];
  for (const type of ['mousemove', 'mousedown', 'mouseup', 'click', 'wheel', 'keydown', 'keyup']) {
    window.addEventListener(
      type,
      (event) => {
        const seen = epoch();
        const entry: SeenInput = {
          type,
          t: Math.min(toEpoch(event.timeStamp), seen),
          seen,
          trusted: event.isTrusted,
        };
        if (event instanceof MouseEvent) {
          entry.x = event.clientX;
          entry.y = event.clientY;
          entry.cursor = cursorAt(event.clientX, event.clientY, event.target);
        } else if (event instanceof KeyboardEvent) {
          entry.key = event.key;
        }
        inputs.push(entry);
        if (type !== 'mousemove') {
          discrete.push({ t: entry.t, seen: entry.seen });
        }
      },
      { capture: true, passive: true },
    );
  }

  // ----------------------------------------------------------------------- frame state

  const ambient = config.ambient ?? [];
  /** Whether `node` lives inside an ambient live widget that does not prevent wait stillness. */
  const inAmbient = (node: Node | null | undefined): boolean => {
    if (ambient.length === 0 || node === null || node === undefined) {
      return false;
    }
    const element = node instanceof Element ? node : node.parentElement;
    if (element === null) {
      return false;
    }
    for (const selector of ambient) {
      try {
        if (element.closest(selector) !== null) {
          return true;
        }
      } catch {
        invalid.add(selector);
      }
    }
    return false;
  };
  let mutations = 0;
  new MutationObserver((records) => {
    if (ambient.length === 0) {
      mutations += records.length;
      return;
    }
    for (const record of records) {
      if (!inAmbient(record.target)) {
        mutations += 1;
      }
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true });

  /**
   * Whether any of an element could be seen: it is rendered, not transparent or hidden,
   * and some of its box is left inside the window and inside every ancestor that clips
   * its overflow. A collapsed folder keeps its loading placeholder laid out, with a height,
   * inside a group of no height that clips it.
   */
  const shown = (element: Element): boolean => {
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) {
      return false;
    }
    const box = element.getBoundingClientRect();
    let left = Math.max(box.left, 0);
    let top = Math.max(box.top, 0);
    let right = Math.min(box.right, innerWidth);
    let bottom = Math.min(box.bottom, innerHeight);
    for (let up = element.parentElement; up !== null; up = up.parentElement) {
      if (right - left < 1 || bottom - top < 1) {
        return false;
      }
      const style = getComputedStyle(up);
      if (style.overflowX !== 'visible' || style.overflowY !== 'visible') {
        const clip = up.getBoundingClientRect();
        left = Math.max(left, clip.left);
        top = Math.max(top, clip.top);
        right = Math.min(right, clip.right);
        bottom = Math.min(bottom, clip.bottom);
      }
    }
    return right - left >= 1 && bottom - top >= 1;
  };
  const anyShown = (selector: string, bad: Set<string> = invalid): boolean => {
    for (const element of queryAll(selector, bad)) {
      if (shown(element)) {
        return true;
      }
    }
    return false;
  };
  /** The busy selectors that match something a person could see now. */
  const busyNow = (): string[] => config.busy.filter((selector) => anyShown(selector));
  /** The reading selectors that match now: states that paint nothing but say a read runs. */
  const readingNow = (): string[] => config.reading.filter((selector) => anyShown(selector));
  // The busy elements a record names, at most this many: enough to tell one row from
  // another, and few enough that a list of breathing rows stays one line.
  const BUSY_WHERE = 6;
  /** What each shown busy element is: its selector, the row it is in, and its text's start. */
  const busyWhere = (): string[] => {
    const out: string[] = [];
    for (const selector of config.busy) {
      for (const element of queryAll(selector)) {
        if (out.length >= BUSY_WHERE) {
          return out;
        }
        if (!shown(element)) {
          continue;
        }
        const row = element.closest('[data-number], [data-path], [aria-label], [id]');
        const name =
          row?.getAttribute('data-number') ??
          row?.getAttribute('data-path') ??
          row?.getAttribute('aria-label') ??
          row?.id ??
          '';
        const text = element.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);
        out.push(`${selector} ${element.className} [${name}] ${text}`.trim());
      }
    }
    return out;
  };

  /** A finite animation or transition in progress; a spinner's endless turn is not one. */
  const animating = (): number => {
    let running = 0;
    for (const animation of document.getAnimations()) {
      const effect = animation.effect;
      const end = effect?.getComputedTiming().endTime;
      const target =
        effect !== null && 'target' in effect ? (effect as KeyframeEffect).target : null;
      if (animation.playState === 'running' && Number.isFinite(Number(end)) && !inAmbient(target)) {
        running += 1;
      }
    }
    return running;
  };

  const lastBox: Record<string, string> = {};
  let regionLog: Drained['regions'] = [];
  /** Read every named region's box; true if any differs from the frame before. */
  const readRegions = (t: number): boolean => {
    let moved = false;
    for (const [name, selector] of Object.entries(config.regions)) {
      const box = query(selector)?.getBoundingClientRect();
      const key = box ? `${box.left},${box.top},${box.width},${box.height}` : '';
      if (lastBox[name] === key) {
        continue;
      }
      moved = moved || lastBox[name] !== undefined;
      lastBox[name] = key;
      regionLog.push({
        t,
        name,
        box: box ? { x: box.left, y: box.top, w: box.width, h: box.height } : null,
      });
    }
    return moved;
  };

  // ----------------------------------------------------------------------------- waits

  /** What of a named wait does not hold. */
  function unmet(name: string, args: string[]): string[] {
    const spec = own(config.waits, name);
    if (spec === undefined) {
      return [`no wait named ${name}`];
    }
    const failing: string[] = [];
    const bad = new Set<string>();
    for (const selector of spec.present ?? []) {
      const filled = fill(selector, args, quoted);
      if (query(filled, bad) === null) {
        failing.push(`not present: ${filled}`);
      }
    }
    for (const selector of spec.absent ?? []) {
      const filled = fill(selector, args, quoted);
      if (query(filled, bad) !== null) {
        failing.push(`still present: ${filled}`);
      }
    }
    for (const selector of spec.absent_visible ?? []) {
      const filled = fill(selector, args, quoted);
      if (anyShown(filled, bad)) {
        failing.push(`still shown: ${filled}`);
      }
    }
    for (const [selector, text] of spec.text ?? []) {
      const wanted = fill(text, args, String).toLowerCase();
      const found = query(fill(selector, args, quoted), bad)?.textContent ?? '';
      if (!found.toLowerCase().includes(wanted)) {
        failing.push(`no "${wanted}" in: ${selector}`);
      }
    }
    return bad.size > 0 ? [...bad].map((selector) => `invalid selector: ${selector}`) : failing;
  }

  interface Waiting {
    name: string;
    args: string[];
    mark: number;
    input: number | null;
    since: number;
    deadline: number;
    fromFrame: number;
    firstChange: number | null;
    ready: number | null;
    still: number;
    failing: string[];
    resolve: (result: WaitResult) => void;
  }

  const waiting = new Set<Waiting>();
  let frames: PageFrame[] = [];
  let busyLog: Drained['busy'] = [];
  let lastBusy = '';
  // The page's own requests, as it makes them. Each is logged with its method, its
  // address, and its body's hash, so a POST that asks for something new is not a repeat of
  // the last; and when it ends, its status and how long it took. The helper runs before
  // the page's scripts, so it sees every `fetch` they make.
  let fetchLog: Drained['fetches'] = [];
  /** FNV-1a of a string, enough to tell two bodies apart. */
  const hash = (value: string): string => {
    let h = 0x811c9dc5;
    for (let i = 0; i < value.length; i += 1) {
      h = Math.imul(h ^ value.charCodeAt(i), 0x01000193) >>> 0;
    }
    return h.toString(16);
  };
  /** The requests still on their way: an opaque response ends with status 0, so it is no sign. */
  const pending = new Set<Drained['fetches'][number]>();
  const pageFetch = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    // Logging never stops the page's request: `fetch` takes anything with a string form
    // (a `Location`, an anchor, a URL from another frame), and a request from another
    // frame is no `instanceof Request` here.
    let logged: Drained['fetches'][number] | null = null;
    try {
      const t = epoch();
      const request: { url: string; method?: unknown } | null =
        typeof input === 'object' && 'url' in input && typeof input.url === 'string' ? input : null;
      // A URL, a Location, and an anchor each stringify to their address.
      const raw = request?.url ?? (input as URL | string).toString();
      const url = raw.startsWith(location.origin) ? raw.slice(location.origin.length) : raw;
      const named = init?.method ?? request?.method;
      const method = (typeof named === 'string' ? named : 'GET').toUpperCase();
      const body = typeof init?.body === 'string' ? hash(init.body) : init?.body ? 'binary' : '';
      const entry = { t, method, url, body, status: 0, ms: 0 };
      fetchLog.push(entry);
      pending.add(entry);
      logged = entry;
    } catch {
      // Unlogged, the request still goes.
    }
    const answer = pageFetch(input, init);
    if (logged !== null) {
      const done = (status: number): void => {
        logged.status = status;
        logged.ms = Math.round((epoch() - logged.t) * 10) / 10;
        pending.delete(logged);
      };
      answer.then(
        (response) => {
          done(response.status);
        },
        () => {
          done(-1);
        },
      );
    }
    return answer;
  };
  /** The requests that ended since the last drain; one still on its way waits for the next. */
  const fetchesSince = (): Drained['fetches'] => {
    const out = fetchLog.filter((entry) => !pending.has(entry));
    fetchLog = fetchLog.filter((entry) => pending.has(entry));
    return out;
  };
  let frameCount = 0;
  // When recent frames that changed were read, oldest first, so a wait that starts after its
  // input counts a change the page made before it started: a take registers its wait once
  // it has sent the input, and a short scroll on a loaded machine ended before that.
  let changedAt: number[] = [];
  const CHANGED_KEPT = 600;

  /**
   * One wait's turn at a frame. `still` always holds; `settled` holds once something has
   * changed since the input; a named wait holds while its conditions do. Each resolves
   * after `stillFrames` quiet frames in a row while it holds, and `ready` is when that
   * last held run began (for `still` and `settled`, when the stillness began).
   */
  function advance(wait: Waiting, now: number, quiet: boolean): void {
    if (!quiet && wait.firstChange === null) {
      wait.firstChange = now;
    }
    const builtIn = wait.name === 'settled' || wait.name === 'still';
    let broken: string[];
    try {
      if (!builtIn) {
        wait.failing = unmet(wait.name, wait.args);
      } else if (wait.name === 'settled' && wait.firstChange === null) {
        wait.failing = ['nothing has changed since the input'];
      } else {
        wait.failing = [];
      }
      broken = [
        ...[...invalid].map((selector) => `invalid selector: ${selector}`),
        ...wait.failing.filter((line) => line.startsWith('invalid selector: ')),
      ];
    } catch (error) {
      broken = [`the wait could not be read: ${String(error)}`];
    }
    if (wait.failing.length > 0 || (builtIn && !quiet)) {
      wait.ready = null;
      wait.still = 0;
    } else {
      wait.ready ??= now;
      wait.still = quiet ? wait.still + 1 : 0;
    }
    const base = {
      first_change: wait.firstChange,
      frames: frameCount - wait.fromFrame,
      input: wait.input,
    };
    if (broken.length > 0) {
      waiting.delete(wait);
      wait.resolve({ ok: false, failing: broken, resolved: now, ...base });
    } else if (wait.still >= config.stillFrames) {
      waiting.delete(wait);
      wait.resolve({ ok: true, ready: wait.ready, resolved: now, ...base });
    } else if (now > wait.deadline) {
      waiting.delete(wait);
      const failing = wait.failing.length > 0 ? wait.failing : ['the page did not stay still'];
      wait.resolve({ ok: false, failing, resolved: now, ...base });
    }
  }

  /** One frame's state, read after its layout. */
  function read(rafTime: number): void {
    const t = toEpoch(rafTime);
    const now = epoch();
    frameCount += 1;
    const changes = mutations;
    mutations = 0;
    const moved = readRegions(t);
    const running = animating();
    const busy = busyNow();
    const busyKey = busy.join('\n');
    if (busyKey !== lastBusy) {
      lastBusy = busyKey;
      busyLog.push({ t, busy, where: busy.length > 0 ? busyWhere() : [] });
    }
    frames.push({ t, read: now, mutations: changes, moved, animating: running, busy: busy.length });
    const quiet = changes === 0 && !moved && running === 0;
    if (!quiet) {
      changedAt.push(now);
      if (changedAt.length > CHANGED_KEPT) {
        changedAt = changedAt.slice(-CHANGED_KEPT / 2);
      }
    }
    for (const wait of waiting) {
      // A frame is after an input when it is read after the page saw the input. Its own
      // start can be earlier: an input made between a frame's start and its callbacks is
      // handled first, and that frame already shows what it did.
      // A backend may answer a press before the page has dispatched it, as WebKit does:
      // the wait then counts from the press once the page sees it.
      const pressed = wait.input === null && wait.mark >= 0 ? discrete[wait.mark] : undefined;
      if (pressed !== undefined) {
        wait.input = pressed.t;
        wait.since = pressed.seen;
      }
      if (now > wait.since) {
        advance(wait, now, quiet);
      } else if (now > wait.deadline) {
        waiting.delete(wait);
        wait.resolve({
          ok: false,
          failing: ['the page never saw the input'],
          resolved: now,
          first_change: null,
          frames: frameCount - wait.fromFrame,
          input: null,
        });
      }
    }
  }

  const tick = (rafTime: number): void => {
    const root = document.documentElement as Element | null;
    if (root !== null && NativeResizeObserver !== undefined) {
      const observer = new NativeResizeObserver(() => {
        observer.disconnect();
        read(rafTime);
      });
      observer.observe(root);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  /**
   * Resolve when the named condition has held, on frames read after the input, while the
   * page stayed still for `config.stillFrames` frames in a row: no DOM change, no named
   * region moving, and no finite animation running. The input is the first press, release,
   * or wheel turn the page saw after `mark`; with none, the wait counts from now. The
   * promise always resolves: `ok` is false when the bound passes, with what did not hold.
   */
  function wait(name: string, args: string[], mark: number, boundMs: number): Promise<WaitResult> {
    const input = discrete[mark] ?? null;
    const seen = input?.seen ?? null;
    const before = seen === null ? undefined : changedAt.find((at) => at > seen);
    return new Promise((resolve) => {
      waiting.add({
        name,
        args,
        mark,
        input: input?.t ?? null,
        // With a mark the page has not yet seen pressed past, nothing counts until it has.
        since: input?.seen ?? (mark >= 0 ? Number.POSITIVE_INFINITY : epoch()),
        deadline: epoch() + boundMs,
        fromFrame: frameCount,
        firstChange: before ?? null,
        ready: null,
        still: 0,
        failing: [],
        resolve,
      });
    });
  }

  // The input types whose value no frame shows as text: never drawn, drawn as dots, or
  // drawn as a box or a file name.
  const UNDRAWN_INPUTS = new Set(['hidden', 'password', 'checkbox', 'radio', 'file']);

  /**
   * How far the wall clock (`Date.now`, which a camera's frame times are on) is ahead of
   * this clock, in milliseconds: read at the instant `Date.now` ticks, so it is good to
   * well under its 1 ms step.
   */
  function wallAhead(): number {
    const start = Date.now();
    let now = start;
    while (now === start) {
      now = Date.now();
    }
    return now - epoch();
  }

  host.__vidtk = {
    epoch,
    locate,
    wait,
    wallAhead,
    mark: () => discrete.length,
    drain() {
      const out = { inputs, frames, regions: regionLog, busy: busyLog, fetches: fetchesSince() };
      inputs = [];
      frames = [];
      regionLog = [];
      busyLog = [];
      return out;
    },
    visibleText() {
      // `innerText` leaves out what a form field holds, which a frame shows as surely, so
      // each field's value follows it.
      const fields = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
        'input, textarea',
      );
      const values = [...fields]
        .filter((field) => field.tagName !== 'INPUT' || !UNDRAWN_INPUTS.has(field.type))
        .map((field) => field.value)
        .filter((value) => value !== '');
      return {
        title: document.title,
        // A document may have no body yet.
        text: [(document.body as HTMLElement | null)?.innerText ?? '', ...values].join('\n'),
      };
    },
    state() {
      return {
        // A page still reading is not done, though it shows nothing busy.
        busy: [...busyNow(), ...readingNow()],
        animating: animating(),
        frames: frameCount,
        online: navigator.onLine,
      };
    },
  };
}

/** The script the driver injects at each document's start: the helper and its configuration. */
export function pageHelperScript(config: HelperConfig): string {
  return `(${installPageHelper.toString()})(${JSON.stringify(config)});`;
}
