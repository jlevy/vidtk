/**
 * `verify` for a GUI take: the frame-exact check on the lossless master, and the checks of
 * the take and its deliveries. Ported from gui-demo's `verify.mjs`.
 *
 * | Check | Holds when |
 * | --- | --- |
 * | `waits` | every wait resolved before its bound, and the take ended well |
 * | `input` | discrete events reach the page trusted, and pointer bursts contain no unexpected motion |
 * | `holds` | no hold shows a busy state (the target map's `busy`) longer than `verify.busy_seconds` |
 * | `loading` | nothing filmed (a wait, a hold, or the tail) shows one longer than that |
 * | `frames` | the master changes on exactly the frames where the stage's state does |
 * | `cursor` | the page saw one press for each click step, and at each press's frame the modelled and drawn cursor's tip is inside the target, within `verify.cursor_slack`; with no click and no press, not applicable |
 * | `captions` | no caption covers the cursor or a target, and each stays `captions.min_seconds`; with overlays off, none is drawn |
 * | `hygiene` | nothing a viewer could read names this machine, its user, or its paths, outside `hygiene.allow`, which never passes a path |
 * | `delivery` | the web MP4 has the level, pixel format, and colour tags its profile sets; with none delivered, not applicable |
 *
 * A still adds `still`: its PNG is the size the stage draws a still and keeps its alpha.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { homedir, hostname, userInfo } from 'node:os';
import { basename, isAbsolute, join, relative } from 'node:path';
import { z } from 'zod';
import {
  captionMinSeconds,
  type ComposeOptions,
  composeStage,
  INPUT_CLOCK_SLACK_S,
} from '../core/composition.js';
import { spawnSync } from '../core/commands.js';
import { CliError } from '../core/errors.js';
import { changedFramesByHash, expectedChangeFrames, firstFrameAtOrAfter } from '../core/frames.js';
import {
  BADGE_POSITIONS,
  BADGE_SIZES,
  CALLOUT_POSITIONS,
  CALLOUT_SIZES,
  CALLOUT_SURFACES,
  captionsEnabled,
  cursorAt,
  DEFAULT_BADGE_POSITION,
  DEFAULT_BADGE_SIZE,
  DEFAULT_CALLOUT_FADE,
  DEFAULT_CALLOUT_POSITION,
  DEFAULT_CALLOUT_RADIUS,
  DEFAULT_CALLOUT_SIZE,
  DEFAULT_CALLOUT_SURFACE,
  eventTimes,
  type Rect,
  STAGE_BACKDROPS,
  STAGE_STYLES,
  type StageData,
  zoomAt,
} from '../core/overlays.js';
import { PROFILES } from '../core/profiles.js';
import type { Allowance, VideoSettings } from '../core/settings.js';
import { findProgram } from '../core/tools.js';
import { ofKind, readTrack, type RecordOf, type TrackRecord } from '../core/track.js';
import { probe, type StreamInfo, videoReceiptPath } from '../render/capture.js';
import { compositePath, type CompositeEntry } from '../render/gui.js';

export interface Check {
  name: string;
  ok: boolean;
  /** An inapplicable check does not fail the take or count as a pass. */
  applicable?: false;
  summary: string;
  details: string[];
}

export interface GuiVerifyResult {
  ok: boolean;
  checks: Check[];
  /** Each wait's latency from its input, reported without a verdict. */
  latencies: {
    step: number;
    action: string;
    wait: string | null | undefined;
    first_change_ms: number | null | undefined;
    ready_ms: number | null | undefined;
  }[];
}

/** The thresholds and rules the checks read, from the settings. */
export interface GuiVerifySettings {
  hygiene: { deny: string[]; allow: Allowance[] };
  verify: { cursor_slack: number; busy_seconds: number };
  video: VideoSettings;
}

/**
 * The bound on decoding the master to hash its frames: 73 s for the 1,548 frames of a
 * 2400x1704 master of a 26 s take at a load average of 20 on 10 cores (gui-demo,
 * 2026-12-01), about 0.05 s a frame; 900 s covers a take of about 4 minutes.
 */
const FRAMEHASH_BOUND_MS = 900_000;

/** The driver's name for each event, and the page's. */
const SEEN_AS: Record<string, string> = {
  mousePressed: 'mousedown',
  mouseReleased: 'mouseup',
  mouseMoved: 'mousemove',
  mouseWheel: 'wheel',
  keyDown: 'keydown',
  keyUp: 'keyup',
};

const overlap = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (point: { x: number; y: number }, rect: Rect, slack: number): boolean =>
  point.x >= rect.x - slack &&
  point.x <= rect.x + rect.w + slack &&
  point.y >= rect.y - slack &&
  point.y <= rect.y + rect.h + slack;
const ms = (value: number): string => `${String(Math.round(value * 10) / 10)} ms`;
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function checkWaits(records: readonly TrackRecord[]): Check {
  const waits = ofKind(records, 'wait');
  const failed = waits.filter((wait) => !wait.ok);
  return {
    name: 'waits',
    ok: failed.length === 0 && ofKind(records, 'end')[0]?.ok === true,
    summary: `${waits.length - failed.length} of ${waits.length} waits resolved before their bound`,
    details: failed.map(
      (wait) => `step ${wait.step + 1} ${String(wait.wait)}: ${(wait.failing ?? []).join('; ')}`,
    ),
  };
}

/**
 * WebKit can re-dispatch a trusted move when scrolling or layout changes what is under
 * a stationary pointer. Accept repeated coordinates only if the distinct observed
 * moves still form an ordered subset of the sent points. WebKit rounds CSS coordinates.
 */
function webKitReplayedMoves(
  sent: readonly RecordOf<'sent'>[],
  seen: readonly RecordOf<'input'>[],
): boolean {
  let next = 0;
  let previous: { x: number; y: number } | undefined;
  for (const { x, y } of seen) {
    if (x === undefined || y === undefined) {
      return false;
    }
    if (previous?.x === x && previous.y === y) {
      continue;
    }
    let point = sent[next];
    while (
      point !== undefined &&
      (point.x === undefined ||
        point.y === undefined ||
        Math.abs(point.x - x) >= 1 ||
        Math.abs(point.y - y) >= 1)
    ) {
      point = sent[++next];
    }
    if (point === undefined) {
      return false;
    }
    next += 1;
    previous = { x, y };
  }
  return true;
}

export function checkInput(records: readonly TrackRecord[]): Check {
  const inputs = ofKind(records, 'input');
  const untrusted = inputs.filter((input) => input.trusted !== true);
  const details = untrusted.map((input) => `untrusted ${input.type} at ${input.t} s`);
  const native = ofKind(records, 'take')[0]?.backend === 'macos';
  const delays: number[] = [];
  let matched = 0;
  let sentCount = 0;
  for (const [sentType, seenType] of Object.entries(SEEN_AS)) {
    const sent = ofKind(records, 'sent').filter((event) => event.type === sentType);
    const seen = inputs.filter((input) => input.type === seenType);
    sentCount += sent.length;
    if (seenType === 'mousemove' || seenType === 'wheel') {
      // A browser may hand a page several moves or wheel turns as one event.
      const extra = seen.length > sent.length;
      const replayed =
        extra && native && seenType === 'mousemove' && webKitReplayedMoves(sent, seen);
      if ((extra && !replayed) || (sent.length > 0 && seen.length === 0)) {
        details.push(`${sent.length} ${sentType} sent, ${seen.length} ${seenType} seen`);
      } else {
        matched += sent.length;
      }
      continue;
    }
    if (sent.length !== seen.length) {
      details.push(`${sent.length} ${sentType} sent, ${seen.length} ${seenType} seen`);
      continue;
    }
    sent.forEach((event, index) => {
      const arrived = seen[index]!;
      if (event.key !== undefined && event.key !== arrived.key) {
        details.push(`sent key ${event.key}, the page saw ${String(arrived.key)}`);
      } else {
        matched += 1;
        delays.push((arrived.t - event.t) * 1000);
      }
    });
  }
  const sorted = delays.toSorted((a, b) => a - b);
  const spread =
    sorted.length === 0
      ? ''
      : `; the page's event time minus the driver's send time: ${ms(sorted[0]!)} to ${ms(sorted.at(-1)!)}, median ${ms(sorted[sorted.length >> 1]!)}`;
  return {
    name: 'input',
    ok: details.length === 0 && sentCount > 0,
    summary: `${matched} of ${sentCount} events sent arrived, ${inputs.length - untrusted.length} of ${inputs.length} seen were trusted${spread}`,
    details,
  };
}

export function checkHolds(records: readonly TrackRecord[], busySeconds: number): Check {
  const steps = ofKind(records, 'step');
  const busy = ofKind(records, 'busy');
  const details: string[] = [];
  let holds = 0;
  for (const begin of steps.filter((step) => step.phase === 'begin' && (step.hold ?? 0) > 0)) {
    const end = steps.find((step) => step.phase === 'end' && step.step === begin.step);
    if (end === undefined) {
      continue;
    }
    holds += 1;
    const hold = begin.hold ?? 0;
    // The hold is the step's last `hold` seconds: whatever came before it was the wait.
    const from = end.t - hold;
    busy.forEach((state, index) => {
      const until = busy[index + 1]?.t ?? Number.POSITIVE_INFINITY;
      const shown = Math.min(until, end.t) - Math.max(state.t, from);
      if (state.busy.length > 0 && shown > busySeconds) {
        details.push(
          `step ${begin.step + 1} (${String(begin.verb)} ${String(begin.argument)}): ${state.busy.join(', ')} ` +
            `shown for ${Math.round(shown * 1000)} ms of its ${hold} s hold`,
        );
      }
    });
  }
  return {
    name: 'holds',
    ok: details.length === 0,
    summary: `${holds} holds, ${details.length} busy states shown in them`,
    details,
  };
}

/**
 * Nothing the film shows is loading: the holds check's rule over the whole filmed time,
 * from the start to the take's `end` record, waits and the tail included. A wait shows
 * what it waits for, so a placeholder in one is on screen as surely as in a hold.
 */
export function checkLoading(records: readonly TrackRecord[], busySeconds: number): Check {
  const steps = ofKind(records, 'step');
  const busy = ofKind(records, 'busy');
  const end =
    ofKind(records, 'end')[0]?.t ?? steps.findLast((step) => step.phase === 'end')?.t ?? 0;
  const details: string[] = [];
  busy.forEach((state, index) => {
    const from = Math.max(state.t, 0);
    const until = Math.min(busy[index + 1]?.t ?? Number.POSITIVE_INFINITY, end);
    if (state.busy.length === 0 || until - from <= busySeconds || until <= from) {
      return;
    }
    const step = steps.findLast((each) => each.phase === 'begin' && each.t <= from);
    const at =
      step === undefined
        ? 'before the first step'
        : `step ${step.step + 1} (${String(step.verb)} ${String(step.argument)})`;
    const where = (state.where ?? []).slice(0, 2).map((each) => each.slice(0, 60));
    details.push(
      `${at}: ${state.busy.join(', ')} shown for ${Math.round((until - from) * 1000)} ms at ` +
        `${from.toFixed(2)} s${where.length > 0 ? `: ${where.join('; ')}` : ''}`,
    );
  });
  return {
    name: 'loading',
    ok: details.length === 0,
    summary: `${details.length} busy states shown in ${end.toFixed(1)} s filmed`,
    details,
  };
}

export function checkBusyStates(records: readonly TrackRecord[], busySeconds: number): Check[] {
  const selectors = ofKind(records, 'take')[0]?.busy_selectors;
  const observed =
    selectors === undefined && ofKind(records, 'busy').some(({ busy }) => busy.length > 0);
  if ((selectors?.length ?? 0) > 0 || observed) {
    return [checkHolds(records, busySeconds), checkLoading(records, busySeconds)];
  }
  const summary =
    selectors === undefined
      ? 'the take does not record which busy selectors it used'
      : 'no busy selectors were configured in the target map';
  return ['holds', 'loading'].map((name) => ({
    name,
    ok: true,
    applicable: false,
    summary,
    details: [],
  }));
}

export function checkFrames(data: StageData, master: string, fps: number, frames: number): Check {
  if (data.frames.length === 0) {
    return {
      name: 'frames',
      ok: false,
      summary: 'the take has 0 captured frames',
      details: ['no footage frames were recorded in track.jsonl'],
    };
  }
  const expected = expectedChangeFrames(eventTimes(data, fps), fps);
  const result = spawnSync(
    findProgram('ffmpeg'),
    ['-loglevel', 'error', '-i', master, '-map', '0:v:0', '-f', 'framehash', '-'],
    { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: FRAMEHASH_BOUND_MS },
  );
  if (result.status !== 0) {
    return {
      name: 'frames',
      ok: false,
      summary: `ffmpeg could not read ${basename(master)}`,
      details: [result.stderr.trim() || String(result.error ?? result.signal)],
    };
  }
  const observed = changedFramesByHash(result.stdout);
  const missing = [...expected].filter((f) => !observed.changed.has(f)).sort((a, b) => a - b);
  const unexpected = [...observed.changed].filter((f) => !expected.has(f)).sort((a, b) => a - b);
  const details: string[] = [];
  if (observed.frames !== frames) {
    details.push(`the master has ${observed.frames} frames, the render wrote ${frames}`);
  }
  if (missing.length > 0) {
    details.push(`expected a change and saw none at frames ${missing.slice(0, 20).join(', ')}`);
  }
  if (unexpected.length > 0) {
    details.push(`saw a change none was expected at frames ${unexpected.slice(0, 20).join(', ')}`);
  }
  return {
    name: 'frames',
    ok: details.length === 0,
    summary:
      `${expected.size} frames expected to change, ${observed.changed.size} changed, ` +
      `${missing.length} missing, ${unexpected.length} unexpected, of ${observed.frames}`,
    details,
  };
}

type Zoom = ReturnType<typeof zoomAt>;

/** A point of the stage as a point of the window's contents: out of the margin, back through the zoom. */
const toWindow = (
  point: { x: number; y: number },
  frame: Rect,
  zoom: Zoom,
): { x: number; y: number } => ({
  x: (point.x - frame.x - zoom.x) / zoom.scale,
  y: (point.y - frame.y - zoom.y) / zoom.scale,
});

/** A rectangle of the window's contents as one of the stage. */
const toStage = (rect: Rect, frame: Rect, zoom: Zoom): Rect => ({
  x: frame.x + zoom.x + rect.x * zoom.scale,
  y: frame.y + zoom.y + rect.y * zoom.scale,
  w: rect.w * zoom.scale,
  h: rect.h * zoom.scale,
});

/**
 * Whether the cursor, modelled and drawn, is on its target at each press. A take that
 * clicks nothing, no click step and no press the page saw, passes and says the check did
 * not apply; a take with a click step must show the page one press for each.
 */
export function checkCursor(
  records: readonly TrackRecord[],
  data: StageData,
  composite: readonly CompositeEntry[],
  fps: number,
  slack: number,
): Check {
  const clicks = ofKind(records, 'step').filter(
    (step) => step.phase === 'begin' && step.verb === 'click',
  );
  const presses = ofKind(records, 'input').filter((input) => input.type === 'mousedown');
  if (clicks.length === 0 && presses.length === 0) {
    return {
      name: 'cursor',
      ok: true,
      summary: 'not applicable: no clicks to check, as the scenario has no click step',
      details: [],
    };
  }
  const details: string[] = [];
  for (const press of presses) {
    const target =
      press.step !== undefined
        ? data.targets.findLast((candidate) => candidate.step === press.step)
        : data.targets.findLast((candidate) => candidate.t <= press.t + INPUT_CLOCK_SLACK_S);
    if (target === undefined) {
      details.push(`a press at ${press.t} s has no target before it`);
      continue;
    }
    const frame = firstFrameAtOrAfter(press.t, fps);
    const t = Math.min(frame / fps, data.duration);
    // The cursor the model places, and the one the stage measured in the picture that
    // frame shows: the last screenshot at or before it.
    const modelled = cursorAt(data, t);
    const drawn = composite.findLast((entry) => entry.frame <= frame);
    const measured =
      drawn?.tip == null || drawn.window === null
        ? null
        : toWindow(drawn.tip, drawn.window, zoomAt(data, drawn.t));
    for (const [what, tip] of [
      ['modelled', modelled],
      ['drawn', measured],
    ] as const) {
      if (tip === null || !inside(tip, target.rect, slack)) {
        details.push(
          `frame ${frame}, ${target.name}: the ${what} cursor is at ` +
            `${tip === null ? 'nowhere' : `${tip.x.toFixed(1)},${tip.y.toFixed(1)}`}, outside ` +
            JSON.stringify(target.rect),
        );
      }
    }
  }
  // A press's two misses, modelled and drawn, share the text before the first comma.
  const onTarget = presses.length - new Set(details.map((line) => line.split(',')[0])).size;
  if (presses.length !== clicks.length) {
    details.unshift(`${clicks.length} click steps, and the page saw ${presses.length} presses`);
  }
  return {
    name: 'cursor',
    ok: details.length === 0,
    summary: `${presses.length} clicks, the cursor on its target at ${onTarget}`,
    details,
  };
}

export function checkCaptions(
  data: StageData,
  composite: readonly CompositeEntry[],
  minSeconds: number,
): Check {
  if (!captionsEnabled(data)) {
    // Captions off: no caption may be drawn at all.
    const drawn = composite.filter((entry) => entry.caption !== null).length;
    return {
      name: 'captions',
      ok: drawn === 0,
      summary: `text overlays off: ${drawn} of ${composite.length} drawn frames show a caption`,
      details: drawn === 0 ? [] : [`${drawn} frames show a caption with overlays off`],
    };
  }
  if (data.captions.length === 0) {
    return {
      name: 'captions',
      ok: true,
      summary: 'not applicable: the scenario has no caption',
      details: [],
    };
  }
  const details = new Set<string>();
  let frames = 0;
  for (const entry of composite) {
    if (entry.caption === null || entry.window === null) {
      continue;
    }
    frames += 1;
    const zoom = zoomAt(data, entry.t);
    if (entry.tip !== null && inside(entry.tip, entry.caption, 0)) {
      details.add(`a caption covers the cursor at frame ${entry.frame}`);
    }
    // The target in play: located at or before this frame, by a step not yet over.
    const target = data.targets.findLast(
      (candidate) => candidate.t <= entry.t && entry.t < candidate.t1,
    );
    if (target !== undefined && overlap(entry.caption, toStage(target.rect, entry.window, zoom))) {
      details.add(`a caption covers ${target.name}, first at frame ${entry.frame}`);
    }
  }
  for (const caption of data.captions) {
    // The stage gives a caption way to the next one and to the end of the take. Only the
    // end may cut one short: a caption the next replaces before a viewer can read it is
    // the scenario's to fix, by a longer hold or a later caption.
    const cutByEnd = caption.t1 === data.duration;
    if (caption.t1 - caption.t0 < minSeconds - 1e-6 && !cutByEnd) {
      details.add(`"${caption.text}" shows for ${(caption.t1 - caption.t0).toFixed(2)} s`);
    }
  }
  const shortest = Math.min(...data.captions.map((caption) => caption.t1 - caption.t0));
  return {
    name: 'captions',
    ok: details.size === 0,
    summary:
      `${data.captions.length} captions over ${frames} drawn frames, the shortest ` +
      `${shortest.toFixed(2)} s; none covers the cursor or a target`,
    details: [...details],
  };
}

/**
 * A hygiene rule: its name, its pattern, and whether an allowed string hides what it
 * finds. No allowance hides a path: a path names this machine wherever it appears.
 */
export interface HygieneRule {
  name: string;
  pattern: RegExp;
  allowable: boolean;
}

/**
 * What the hygiene check denies in visible text, on this machine: its home directory and
 * any home path, its user and host names as words, the working directory's path from the
 * home directory, an agent's worktree, and the scenario's own words (`hygiene.deny`).
 */
export function hygieneRules(
  deny: readonly string[],
  machine: { home: string; user: string; host: string; cwd: string } = {
    home: homedir(),
    user: userInfo().username,
    host: hostname().split('.')[0] ?? hostname(),
    cwd: process.cwd(),
  },
): HygieneRule[] {
  const pathRule = (name: string, pattern: RegExp): HygieneRule => ({
    name,
    pattern,
    allowable: false,
  });
  const wordRule = (name: string, pattern: RegExp): HygieneRule => ({
    name,
    pattern,
    allowable: true,
  });
  // A name as a word of its own, in any case: `jlevy` is not the user `levy`, and `Levy`
  // is; a host `mac` is not in `macOS`. An empty name is no word, and would match all.
  const word = (name: string): RegExp => new RegExp(`(?<![\\w-])${literal(name)}(?![\\w-])`, 'i');
  const fromHome = relative(machine.home, machine.cwd);
  // Only a path of two or more parts is specific enough to deny: `src` alone is a word.
  const specific =
    fromHome !== '' &&
    !fromHome.startsWith('..') &&
    !isAbsolute(fromHome) &&
    fromHome.includes('/');
  return [
    pathRule('the home directory', new RegExp(literal(machine.home))),
    pathRule('a path under /Users or /home', /\/(?:Users|home)\/[\w.-]+/),
    ...(machine.user === '' ? [] : [wordRule('the user name', word(machine.user))]),
    ...(machine.host === '' ? [] : [wordRule('the host name', word(machine.host))]),
    ...(specific ? [pathRule('the working directory', new RegExp(literal(fromHome)))] : []),
    pathRule("an agent's worktree", /\.claude\/worktrees/),
    ...deny.map((denied) => wordRule(`"${denied}"`, new RegExp(literal(denied), 'i'))),
  ];
}

/** What an allowed string's text becomes: neither a word's character nor a hyphen. */
const HYGIENE_MASK = '\0';

/**
 * Where a text breaks the hygiene rules: each rule's first match. Every exact occurrence
 * of an allowed string is masked before the allowable rules run, so a name the allowance
 * covers passes and the same name anywhere else fails. The path rules read the text
 * unmasked. Masking keeps the text's length, so an index is the unmasked text's.
 */
export function hygieneBreaks(
  text: string,
  rules: readonly HygieneRule[],
  allowed: readonly string[],
): { name: string; index: number }[] {
  // One unit for one unit: indexOf counts UTF-16 units, and so does split('').
  const masked = text.split('');
  for (const each of allowed.filter((each) => each !== '')) {
    for (let at = text.indexOf(each); at !== -1; at = text.indexOf(each, at + 1)) {
      masked.fill(HYGIENE_MASK, at, at + each.length);
    }
  }
  const maskedText = masked.join('');
  const found: { name: string; index: number }[] = [];
  for (const rule of rules) {
    const match = rule.pattern.exec(rule.allowable ? maskedText : text);
    if (match) {
      found.push({ name: rule.name, index: match.index });
    }
  }
  return found;
}

export function checkHygiene(
  records: readonly TrackRecord[],
  data: StageData,
  hygiene: GuiVerifySettings['hygiene'],
  rules: readonly HygieneRule[] = hygieneRules(hygiene.deny),
): Check {
  const allowed = hygiene.allow.map((allowance) => allowance.text);
  const texts = [
    ...ofKind(records, 'text').map((text) => ({
      where: `step ${text.step + 1} ${text.when}`,
      text: `${text.title}\n${text.text}`,
    })),
    {
      where: "the stage's own words",
      text: [
        data.title,
        ...data.captions.map((c) => c.text),
        ...data.chapters.map((c) => c.title),
        ...(data.callouts ?? []).flatMap((c) =>
          [c.eyebrow, c.wordmark, c.title, c.body].filter(
            (part): part is string => part !== undefined,
          ),
        ),
      ].join('\n'),
    },
  ];
  const details: string[] = [];
  let characters = 0;
  for (const { where, text } of texts) {
    characters += text.length;
    for (const { name, index } of hygieneBreaks(text, rules, allowed)) {
      details.push(
        `${where}: ${name} (${JSON.stringify(text.slice(Math.max(index - 20, 0), index + 40))})`,
      );
    }
  }
  return {
    name: 'hygiene',
    ok: details.length === 0 && texts.length > 1,
    summary:
      `${texts.length} dumps of visible text, ${characters} characters, against ${rules.length} ` +
      `rules, with ${allowed.length} allowed strings masked`,
    details: details.slice(0, 12),
  };
}

const StageComposeReceipt = z.strictObject({
  style: z.enum(STAGE_STYLES),
  backdrop: z.enum(STAGE_BACKDROPS),
  padding: z.number(),
  captions: z.boolean().nullable(),
  badges: z.boolean().nullable(),
  badgesPosition: z.enum(BADGE_POSITIONS).default(DEFAULT_BADGE_POSITION),
  badgesSize: z.enum(BADGE_SIZES).default(DEFAULT_BADGE_SIZE),
  badgesRadius: z.number().nullable().default(null),
  callouts: z.boolean().nullable().default(null),
  calloutPosition: z.enum(CALLOUT_POSITIONS).default(DEFAULT_CALLOUT_POSITION),
  calloutSurface: z.enum(CALLOUT_SURFACES).default(DEFAULT_CALLOUT_SURFACE),
  calloutSize: z.enum(CALLOUT_SIZES).default(DEFAULT_CALLOUT_SIZE),
  calloutRadius: z.number().default(DEFAULT_CALLOUT_RADIUS),
  calloutFade: z.number().default(DEFAULT_CALLOUT_FADE),
  accent: z.string().nullable().default(null),
  titleBarMarkHeight: z.number().optional(),
  chapters: z.boolean().nullable(),
  title: z.boolean().nullable(),
  cursorIdleSeconds: z.number().nullable(),
});

/** The receipt fields `verify` reads beside a GUI video. */
const RenderReceipt = z.looseObject({
  kind: z.literal('vidtk.gui-render'),
  capture: z.looseObject({
    fps: z.number().positive(),
    frames: z.number().int().nonnegative(),
    width: z.number().positive(),
    height: z.number().positive(),
    scale: z.number().positive(),
  }),
  compose: z.looseObject({
    overlays: z.boolean(),
    captionSeconds: z.number(),
    captionFade: z.number(),
    zoomRamp: z.number(),
    stage: StageComposeReceipt.optional(),
  }),
});
type RenderReceipt = z.infer<typeof RenderReceipt>;

/** A GUI video's receipt, checked. */
export function readGuiRenderReceipt(video: string): RenderReceipt {
  const file = videoReceiptPath(video);
  if (!existsSync(file)) {
    throw new CliError(`no receipt beside ${video} (${basename(file)}): render it with vidtk`);
  }
  const parsed = RenderReceipt.safeParse(JSON.parse(readFileSync(file, 'utf8')));
  if (!parsed.success) {
    throw new CliError(
      `${file}: not a GUI render receipt (${parsed.error.issues[0]?.message ?? ''})`,
    );
  }
  return parsed.data;
}

export function checkDelivery(web: string | null, video: VideoSettings): Check {
  if (web === null) {
    return {
      name: 'delivery',
      ok: true,
      summary: 'no web MP4 was delivered: not applicable',
      details: [],
    };
  }
  if (!existsSync(web)) {
    return {
      name: 'delivery',
      ok: false,
      summary: `${basename(web)} is missing`,
      details: ['deliver the web MP4 beside the master, or name it with --web'],
    };
  }
  const { capture } = readGuiRenderReceipt(web);
  const args = PROFILES.web.deriveArgs(capture, video);
  const stream: StreamInfo = probe(web);
  const wanted: Record<string, string> = {
    codec: 'h264',
    profile: 'High',
    level: args[args.indexOf('-level:v') + 1] ?? '',
    pix_fmt: 'yuv420p',
    color_space: 'bt709',
    color_transfer: 'bt709',
    color_primaries: 'bt709',
  };
  const got = stream as Record<string, string | undefined>;
  const details = Object.entries(wanted)
    .filter(([key, value]) => got[key] !== value)
    .map(([key, value]) => `${key} is ${String(got[key])}, the web profile sets ${value}`);
  return {
    name: 'delivery',
    ok: details.length === 0,
    summary: `${basename(web)}: ${Object.values(stream).join(', ')}`,
    details,
  };
}

/** The still's PNG: the size its receipt says, with an alpha channel (colour type 6, RGBA). */
export function checkStill(file: string): Check {
  if (!existsSync(file)) {
    return { name: 'still', ok: false, summary: `${basename(file)} is missing`, details: [] };
  }
  const header = readFileSync(file).subarray(0, 26);
  const details: string[] = [];
  let size = '';
  if (header.length < 26 || header.toString('latin1', 1, 4) !== 'PNG') {
    details.push('not a PNG');
  } else {
    const width = header.readUInt32BE(16);
    const height = header.readUInt32BE(20);
    size = `${width}x${height}, `;
    const { capture } = readGuiRenderReceipt(file);
    if (width !== capture.width || height !== capture.height) {
      details.push(
        `${width}x${height}, where the still stage is ${capture.width}x${capture.height}`,
      );
    }
    if (header[25] !== 6) {
      details.push(
        `colour type ${String(header[25])}, not RGBA, so the shadow has no transparency`,
      );
    }
  }
  return {
    name: 'still',
    ok: details.length === 0,
    summary: `${basename(file)}: ${size}${(statSync(file).size / 1e6).toFixed(2)} MB`,
    details,
  };
}

/** Read the composite the render wrote beside the master. */
function readComposite(master: string): CompositeEntry[] {
  const file = compositePath(master);
  if (!existsSync(file)) {
    throw new CliError(`no composite beside ${master} (${basename(file)}): render it with vidtk`);
  }
  return readFileSync(file, 'utf8')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as CompositeEntry);
}

export interface GuiVerifyOptions {
  /** The lossless master. */
  master: string;
  /** The web MP4 the `delivery` check reads; beside the master by default, null for none. */
  web?: string | null;
  /** A still to check as well. */
  still?: string;
  settings: GuiVerifySettings;
}

/** Run every check on a take and the video rendered from it. */
export function verifyGuiTake(takeDir: string, options: GuiVerifyOptions): GuiVerifyResult {
  const trackFile = join(takeDir, 'track.jsonl');
  if (!existsSync(trackFile)) {
    throw new CliError(`no take at ${takeDir}: it has no track.jsonl`);
  }
  if (!existsSync(options.master)) {
    throw new CliError(`master not found: ${options.master}`);
  }
  const records = readTrack(trackFile);
  const take = ofKind(records, 'take')[0];
  if (take === undefined) {
    throw new CliError(`${trackFile}: no take record`);
  }
  const rendered = readGuiRenderReceipt(options.master);
  const compose: ComposeOptions = {
    overlays: rendered.compose.overlays,
    captionSeconds: rendered.compose.captionSeconds,
    captionFade: rendered.compose.captionFade,
    zoomRamp: rendered.compose.zoomRamp,
    ...(rendered.compose.stage === undefined ? {} : { stage: rendered.compose.stage }),
  };
  const data = composeStage(takeDir, compose);
  const composite = readComposite(options.master);
  const { settings } = options;
  const web =
    options.web === undefined ? options.master.replace(/\.master\.mp4$/, '.mp4') : options.web;
  const checks = [
    checkWaits(records),
    checkInput(records),
    ...checkBusyStates(records, settings.verify.busy_seconds),
    checkFrames(data, options.master, rendered.capture.fps, rendered.capture.frames),
    checkCursor(records, data, composite, rendered.capture.fps, settings.verify.cursor_slack),
    checkCaptions(data, composite, compose.captionSeconds ?? captionMinSeconds(take)),
    checkHygiene(records, data, settings.hygiene),
    checkDelivery(web, settings.video),
    ...(options.still === undefined ? [] : [checkStill(options.still)]),
  ];
  const latencies = ofKind(records, 'wait').map((wait) => ({
    step: wait.step + 1,
    action: `${String(wait.verb)} ${String(wait.argument)}`.trim(),
    wait: wait.wait,
    first_change_ms: wait.first_change_ms,
    ready_ms: wait.ready_ms,
  }));
  return { ok: checks.every((check) => check.ok), checks, latencies };
}
