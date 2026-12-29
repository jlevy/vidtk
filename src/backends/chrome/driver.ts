/**
 * The shared GUI driver: a scenario's verbs as trusted input over a transport
 * (src/backends/transport.ts), with the page helper (src/core/helper.ts) for targets,
 * waits, and what the page saw. It moves no real pointer and needs no permission.
 *
 * Ported from gui-demo's `backends/chrome/driver.mjs`. It speaks only to `Transport`, so
 * Chrome's DevTools session and the macOS host client run the same driver. Input is paced
 * by the seeded pointer and typing models and dispatched in real time, or on whatever
 * clock the take's camera keeps (`Clock`, src/backends/camera.ts): a real-time camera lets
 * the machine's clock run, and the stepping camera owns a virtual one.
 */

import { performance } from 'node:perf_hooks';
import { z } from 'zod';
import { CliError } from '../../core/errors.js';
import {
  type Drained,
  type HelperConfig,
  type Located,
  pageHelperScript,
  type WaitResult,
} from '../../core/helper.js';
import { isModifierKey, type KeyEvent, keyForCharacter, keyForName } from '../../core/keys.js';
import {
  DEFAULT_POINTER,
  type Point,
  type PointerMove,
  pointerMove,
  type PointerProfile,
} from '../../core/pointer.js';
import {
  DEFAULT_PROFILE,
  enterPause,
  keyIntervals,
  Rng,
  type TypingProfile,
} from '../../core/typing.js';
import { parseReference, type TargetMap } from '../../scenario/gui.js';
import type { Clock, ClockOwner } from '../camera.js';
import type { Transport } from '../transport.js';

/** How long a wheel gesture lasts, seconds, and how far one wheel event turns at most, CSS px. */
const SCROLL_SECONDS = 0.5;
const SCROLL_TICK_PX = 40;
/** How often `open` asks whether the helper has loaded in the new document. */
const HELPER_POLL_MS = 20;
/**
 * Round trips `syncClock` makes, keeping the quickest. Nine kept gui-demo's measured lead
 * within a fraction of a millisecond of the page's own reading.
 */
const SYNC_ROUND_TRIPS = 9;
/** Extra time a wait's protocol call is given past the wait's own bound, for the answer. */
const WAIT_ANSWER_SLACK_MS = 10_000;

/** The machine's clock in epoch milliseconds, as the page helper keeps the page's. */
export const nodeEpoch = (): number => performance.timeOrigin + performance.now();

/** The real-time clock: the machine's, with the page clock `pageAheadMs` ahead of it. */
export function realTimeClock(pageAheadMs: number): Clock {
  return {
    now: () => performance.now(),
    sleepUntil: (ms) =>
      new Promise((resolve) => setTimeout(resolve, Math.max(0, ms - performance.now()))),
    until: (start, pageBoundMs) => start(pageBoundMs + WAIT_ANSWER_SLACK_MS),
    pageNow: () => nodeEpoch() + pageAheadMs,
  };
}

/** A named target the page does not have, or that a press would miss. */
export class TargetError extends CliError {
  constructor(message: string) {
    super(message, 1);
  }
}

/** A target the helper found, and where to press it. */
export type FoundTarget = Extract<Located, { found: true }>;

/** One dispatched input event; `at` is the page clock in epoch milliseconds. */
export interface Sent {
  type: string;
  at: number;
  x?: number;
  y?: number;
  key?: string;
}

/** The clock measurement `syncClock` returns, for the receipt. */
export interface ClockSync {
  page_ahead_ms: number;
  round_trip_ms: number;
  wall_ahead_ms: number;
}

export interface DriverOptions {
  map: TargetMap;
  pointer: { seed: number; profile: PointerProfile };
  typing: { seed: number; profile: TypingProfile };
  /** Milliseconds one wait may take before it fails (`wait.timeout`). */
  waitBoundMs: number;
  /** Frames the page must stay still for a wait to resolve (`wait.still_frames`). */
  stillFrames: number;
}

/** The pointer and typing profiles a scenario's settings describe. */
export function profiles(settings: {
  pointer: { fitts_a: number; fitts_b: number; jitter: number; bow: number };
  typing: { wpm: number; jitter: number };
}): { pointer: PointerProfile; typing: TypingProfile } {
  return {
    pointer: {
      ...DEFAULT_POINTER,
      fittsA: settings.pointer.fitts_a,
      fittsB: settings.pointer.fitts_b,
      sigma: settings.pointer.jitter,
      bowSigma: settings.pointer.bow,
    },
    typing: { ...DEFAULT_PROFILE, wpm: settings.typing.wpm, sigma: settings.typing.jitter },
  };
}

/** What `Page.navigate` says of a page it could not load. */
const NavigateResult = z.looseObject({ errorText: z.string().optional() });

export class Driver implements ClockOwner {
  /** The clock input is paced on; a stepping camera replaces it when it starts. */
  clock: Clock = realTimeClock(0);
  /** Where the pointer is, in CSS pixels. */
  pointer: Point = { x: 0, y: 0 };
  private sent: Sent[] = [];
  private readonly pointerRng: Rng;
  private readonly typingRng: Rng;

  constructor(
    private readonly transport: Transport,
    private readonly options: DriverOptions,
  ) {
    this.pointerRng = new Rng(options.pointer.seed);
    this.typingRng = new Rng(options.typing.seed);
  }

  /** The helper's configuration: the map's names and how many still frames end a wait. */
  helperConfig(): HelperConfig {
    const { map, stillFrames } = this.options;
    return {
      targets: map.targets,
      waits: map.waits,
      regions: map.regions,
      busy: map.busy,
      reading: map.reading,
      ambient: map.ambient,
      stillFrames,
    };
  }

  /** Have every new document start with the helper and its configuration. */
  async install(): Promise<void> {
    await this.transport.send('Page.addScriptToEvaluateOnNewDocument', {
      source: pageHelperScript(this.helperConfig()),
    });
  }

  private async navigate(url: string): Promise<void> {
    // Chrome says at once when it could not load the page (`net::ERR_CONNECTION_REFUSED`),
    // where the helper would only be missing after the wait's bound. A transport that says
    // nothing of the kind returns no `errorText`.
    const navigated = NavigateResult.safeParse(await this.transport.send('Page.navigate', { url }));
    if (navigated.success && navigated.data.errorText !== undefined) {
      throw new CliError(`could not open ${url}: ${navigated.data.errorText}`, 1);
    }
  }

  private async waitUntil(expression: string, timeoutMessage: string): Promise<void> {
    const deadline = Date.now() + this.options.waitBoundMs;
    for (;;) {
      const ready = await this.transport.evaluate<boolean>(expression).catch(() => false);
      if (ready) {
        return;
      }
      if (Date.now() > deadline) {
        throw new CliError(timeoutMessage, 1);
      }
      await new Promise((resolve) => setTimeout(resolve, HELPER_POLL_MS));
    }
  }

  /** Open `url` and wait, at most the wait bound, for the helper to answer in it. */
  async open(url: string): Promise<void> {
    await this.navigate(url);
    // The helper answers once the new document exists; nothing before that can be asked.
    await this.waitUntil(
      "typeof window.__vidtk === 'object'",
      `the page helper did not load at ${url} in ${this.options.waitBoundMs / 1000} s`,
    );
  }

  /**
   * Reload `url` into a brand-new document after off-camera warmup, tearing down any SPA
   * state left on the previous document (even when `url` matches or differs only by hash)
   * while keeping the engine's HTTP cache, compiled scripts, and fonts warm.
   */
  async reopen(url: string): Promise<void> {
    await this.transport.evaluate('window.__vidtk_stale = true');
    await this.navigate('about:blank');
    await this.waitUntil(
      'window.__vidtk_stale !== true',
      `the previous document did not unload before reopening ${url} in ${this.options.waitBoundMs / 1000} s`,
    );
    await this.transport.evaluate('window.__vidtk_stale = true');
    await this.navigate(url);
    await this.waitUntil(
      "typeof window.__vidtk === 'object' && window.__vidtk_stale !== true",
      `the page helper did not load at ${url} in ${this.options.waitBoundMs / 1000} s`,
    );
  }

  /** Call the page helper (`window.__vidtk.<call>`) and return its value. */
  helper<T>(call: string, boundMs?: number): Promise<T> {
    return this.transport.evaluate<T>(`window.__vidtk.${call}`, boundMs);
  }

  /**
   * Measure the page clock against this process's and the wall clock's, and pace input in
   * real time from here on. The page clock's lead over this process's is taken from the
   * quickest of several round trips, where the page's reading falls nearest the middle.
   */
  async syncClock(): Promise<ClockSync> {
    let best = { page_ahead_ms: 0, round_trip_ms: Number.POSITIVE_INFINITY };
    for (let i = 0; i < SYNC_ROUND_TRIPS; i++) {
      const before = nodeEpoch();
      const page = await this.helper<number>('epoch()');
      const after = nodeEpoch();
      if (after - before < best.round_trip_ms) {
        best = { page_ahead_ms: page - (before + after) / 2, round_trip_ms: after - before };
      }
    }
    const wallAhead = await this.helper<number>('wallAhead()');
    this.clock = realTimeClock(best.page_ahead_ms);
    return { ...best, wall_ahead_ms: wallAhead };
  }

  /**
   * A named target's rectangle and the point to press. Scrolls it into view, waits for the
   * page to stand still if that moved anything, and fails if the page lacks the target or
   * a press at the point would land on something else.
   */
  async locate(reference: string): Promise<FoundTarget> {
    const { name, args } = parseReference(reference);
    const call = `locate(${JSON.stringify(name)}, ${JSON.stringify(args)})`;
    let located = await this.helper<Located>(call);
    if (located.found && located.scrolled) {
      await this.wait('still', null);
      located = await this.helper<Located>(call);
    }
    if (!located.found) {
      throw new TargetError(`target ${reference}: the page has no such element`);
    }
    if (!located.hit || located.rect.w === 0 || located.rect.h === 0) {
      throw new TargetError(
        `target ${reference}: a press at ${located.point.x},${located.point.y} would miss it`,
      );
    }
    return located;
  }

  private async mouse(
    type: 'mouseMoved' | 'mousePressed' | 'mouseReleased',
    x: number,
    y: number,
  ): Promise<void> {
    this.sent.push({ type, at: this.clock.pageNow(), x, y });
    await this.transport.send('Input.dispatchMouseEvent', {
      type,
      x,
      y,
      button: type === 'mouseMoved' ? 'none' : 'left',
      buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: type === 'mouseMoved' ? 0 : 1,
    });
    this.pointer = { x, y };
  }

  /** Put the pointer somewhere at once, with no path: where a take's pointer starts. */
  async park(point: Point): Promise<void> {
    await this.mouse('mouseMoved', point.x, point.y);
  }

  /** Move the pointer to a point along a seeded path, a sample a frame. */
  async moveTo(point: Point, width: number): Promise<PointerMove> {
    const move = pointerMove(
      this.pointer,
      point,
      width,
      this.pointerRng,
      this.options.pointer.profile,
    );
    const started = this.clock.now();
    for (const [index, sample] of move.samples.entries()) {
      // A sample whose successor is already due is skipped, as a browser coalesces the
      // moves a busy page has not handled: each is sent only once the last was, and on a
      // loaded machine sending all of them stretched a 0.7 s move to 4.5 s in gui-demo.
      const next = move.samples[index + 1];
      if (next !== undefined && this.clock.now() >= started + next.dt * 1000) {
        continue;
      }
      await this.clock.sleepUntil(started + sample.dt * 1000);
      await this.mouse('mouseMoved', sample.x, sample.y);
    }
    return move;
  }

  hover(target: FoundTarget): Promise<PointerMove> {
    return this.moveTo(target.point, Math.min(target.rect.w, target.rect.h));
  }

  /** Press and release the left button where the pointer is. */
  async press(): Promise<void> {
    await this.mouse('mousePressed', this.pointer.x, this.pointer.y);
    await this.mouse('mouseReleased', this.pointer.x, this.pointer.y);
  }

  private async sendKeyDown(event: KeyEvent): Promise<void> {
    this.sent.push({ type: 'keyDown', at: this.clock.pageNow(), key: event.key });
    await this.transport.send('Input.dispatchKeyEvent', {
      ...event,
      type: event.text === undefined ? 'rawKeyDown' : 'keyDown',
    });
  }

  private async sendKeyUp(event: KeyEvent): Promise<void> {
    this.sent.push({ type: 'keyUp', at: this.clock.pageNow(), key: event.key });
    const { text: _text, ...up } = event;
    await this.transport.send('Input.dispatchKeyEvent', {
      ...up,
      ...(isModifierKey(event) ? { modifiers: 0 } : {}),
      type: 'keyUp',
    });
  }

  private async stroke(event: KeyEvent): Promise<void> {
    await this.sendKeyDown(event);
    await this.sendKeyUp(event);
  }

  /** Press and release the key a scenario's `key:` names. */
  async key(name: string): Promise<void> {
    await this.stroke(keyForName(name));
  }

  /** Press and hold the key `name` until `keyUp(name)` releases it. */
  async keyDown(name: string): Promise<void> {
    await this.sendKeyDown(keyForName(name));
  }

  /** Release a held key previously pressed with `keyDown(name)`. */
  async keyUp(name: string): Promise<void> {
    await this.sendKeyUp(keyForName(name));
  }

  /**
   * Type text a key at a time, at the typing model's seeded intervals. Returns the helper's
   * mark before the last key, for the step's wait.
   */
  async type(text: string): Promise<number> {
    const characters = Array.from(text);
    const intervals = keyIntervals(text, this.typingRng, this.options.typing.profile);
    let due = this.clock.now();
    let mark = await this.mark();
    for (const [index, character] of characters.entries()) {
      due += intervals[index]! * 1000;
      await this.clock.sleepUntil(due);
      if (index === characters.length - 1) {
        mark = await this.mark();
      }
      await this.stroke(keyForCharacter(character));
    }
    return mark;
  }

  /** The typing model's pause between the last typed key and Enter. */
  async pauseBeforeEnter(): Promise<void> {
    await this.clock.sleepUntil(this.clock.now() + enterPause(this.typingRng) * 1000);
  }

  /**
   * Turn the wheel over a point by `by` CSS pixels in all, as one smooth cubic ease-in-out
   * gesture over `durationSeconds`.
   */
  async scroll(point: Point, by: number, durationSeconds = SCROLL_SECONDS): Promise<void> {
    if (by === 0) {
      return;
    }
    const ticks = Math.max(
      1,
      Math.min(
        Math.max(Math.round(durationSeconds * 60), Math.round(Math.abs(by) / SCROLL_TICK_PX)),
        Math.max(1, Math.round(Math.abs(by))),
      ),
    );
    const started = this.clock.now();
    let turned = 0;
    for (let tick = 1; tick <= ticks; tick++) {
      const u = tick / ticks;
      const eased = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      const target = tick === ticks ? Math.round(by) : Math.round(by * eased);
      const delta = target - turned;
      if (delta === 0) {
        continue;
      }
      await this.clock.sleepUntil(started + u * durationSeconds * 1000);
      this.sent.push({ type: 'mouseWheel', at: this.clock.pageNow(), x: point.x, y: point.y });
      await this.transport.send('Input.dispatchMouseEvent', {
        type: 'mouseWheel',
        x: point.x,
        y: point.y,
        deltaX: 0,
        deltaY: delta,
      });
      turned = target;
    }
  }

  /** The helper's count of presses, releases, and wheel turns seen so far. */
  mark(): Promise<number> {
    return this.helper<number>('mark()');
  }

  /**
   * Wait for a named condition, counted from the first press, release, or wheel turn the
   * page saw after `mark`, or from now with no mark.
   * @param reference `still`, `settled`, or a wait the target map names
   */
  wait(reference: string, mark: number | null): Promise<WaitResult> {
    const { name, args } = parseReference(reference);
    const bound = this.options.waitBoundMs;
    const call = `wait(${JSON.stringify(name)}, ${JSON.stringify(args)}, ${mark ?? -1}, ${bound})`;
    return this.clock.until(
      (transportBoundMs) => this.helper<WaitResult>(call, transportBoundMs),
      bound,
    );
  }

  /** Everything the helper logged since the last drain, and everything sent since. */
  async drain(): Promise<Drained & { sent: Sent[] }> {
    const seen = await this.helper<Drained>('drain()');
    const sent = this.sent;
    this.sent = [];
    return { ...seen, sent };
  }

  state(): Promise<{ busy: string[]; animating: number; frames: number; online: boolean }> {
    return this.helper('state()');
  }

  visibleText(): Promise<{ title: string; text: string }> {
    return this.helper('visibleText()');
  }
}
