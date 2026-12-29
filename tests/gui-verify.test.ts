/**
 * src/verify/gui.ts: the checks that read only a track, the stage's data, and the
 * composite, on hand-made records. Nothing here needs a take, a render, Chrome, or ffmpeg.
 * Ported from gui-demo's `tests/verify.test.mjs`; the hygiene rules take the machine as an
 * argument, so these cases name a made-up one instead of this one.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CAPTION_SECONDS, captionMinSeconds } from '../src/core/composition.js';
import { LOOK, type StageData } from '../src/core/overlays.js';
import type { TrackRecord } from '../src/core/track.js';
import type { CompositeEntry } from '../src/render/gui.js';
import {
  checkBusyStates,
  checkCaptions,
  checkCursor,
  checkFrames,
  checkHolds,
  checkHygiene,
  checkInput,
  checkLoading,
  checkWaits,
  hygieneBreaks,
  hygieneRules,
} from '../src/verify/gui.js';

const records = (list: object[]): TrackRecord[] => list as TrackRecord[];
const stageOf = (fields: Partial<StageData>): StageData => ({
  title: '',
  overlays: true,
  window: { width: 400, height: 300, scale: 2 },
  duration: 10,
  frames: [],
  pointer: [],
  clicks: [],
  keys: [],
  captions: [],
  zooms: [],
  chapters: [],
  targets: [],
  look: LOOK,
  ...fields,
});

const step = (index: number, t: number, end: number, verb = 'click', hold = 0): object[] => [
  { t, kind: 'step', phase: 'begin', step: index, verb, argument: 'x', hold },
  { t: end, kind: 'step', phase: 'end', step: index },
];

describe('checkWaits', () => {
  it('fails a wait that fell back to its bound, naming what did not hold', () => {
    const check = checkWaits(
      records([
        { t: 1, kind: 'wait', step: 0, ok: false, wait: 'page', failing: ['no "notes" in: h1'] },
        { t: 2, kind: 'end', ok: false },
      ]),
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.details, ['step 1 page: no "notes" in: h1']);
  });

  it('fails a take that did not end well, though every wait held', () => {
    const check = checkWaits(records([{ t: 1, kind: 'wait', step: 0, ok: true, wait: 'page' }]));
    assert.equal(check.ok, false);
  });
});

describe('checkInput', () => {
  it('passes events the page saw, trusted, one for one', () => {
    const check = checkInput(
      records([
        { t: 1, kind: 'sent', type: 'mousePressed' },
        { t: 1.002, kind: 'input', type: 'mousedown', trusted: true },
        { t: 1.1, kind: 'sent', type: 'keyDown', key: 'a' },
        { t: 1.101, kind: 'input', type: 'keydown', trusted: true, key: 'a' },
      ]),
    );
    assert.equal(check.ok, true, check.details.join('; '));
    assert.match(check.summary, /^2 of 2 events sent arrived/);
  });

  it('fails an untrusted event and a key the page saw as another', () => {
    const check = checkInput(
      records([
        { t: 1, kind: 'sent', type: 'keyDown', key: 'a' },
        { t: 1.001, kind: 'input', type: 'keydown', trusted: false, key: 'b' },
      ]),
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.details, ['untrusted keydown at 1.001 s', 'sent key a, the page saw b']);
  });

  it('lets the page merge moves, but not see more than were sent', () => {
    const merged = checkInput(
      records([
        { t: 1, kind: 'sent', type: 'mouseMoved' },
        { t: 1.01, kind: 'sent', type: 'mouseMoved' },
        { t: 1.02, kind: 'input', type: 'mousemove', trusted: true },
      ]),
    );
    assert.equal(merged.ok, true, merged.details.join('; '));
    const extra = checkInput(
      records([
        { t: 1, kind: 'sent', type: 'mouseMoved' },
        { t: 1.01, kind: 'input', type: 'mousemove', trusted: true },
        { t: 1.02, kind: 'input', type: 'mousemove', trusted: true },
      ]),
    );
    assert.equal(extra.ok, false);
  });

  it('accepts stationary WebKit replays but still rejects motion off the sent path', () => {
    const take = { t: 0, kind: 'take', backend: 'macos' };
    const path = [
      { t: 1, kind: 'sent', type: 'mouseMoved', x: 10.3, y: 11.9 },
      { t: 1.2, kind: 'sent', type: 'mouseMoved', x: 15, y: 12 },
    ];
    const move = { kind: 'input', type: 'mousemove', trusted: true, y: 12 };
    const inputs = [
      { ...move, t: 1.02, x: 10 },
      { ...move, t: 1.08, x: 10 },
      { ...move, t: 1.21, x: 15 },
    ];
    assert.equal(checkInput(records([take, ...path, ...inputs])).ok, true);
    assert.equal(
      checkInput(records([take, ...path, ...inputs, { ...move, t: 1.22, x: 42 }])).ok,
      false,
    );
    assert.equal(
      checkInput(records([{ ...take, backend: 'chrome' }, ...path, ...inputs])).ok,
      false,
    );
  });
});

describe('checkHolds', () => {
  it('fails a busy state shown in a hold for longer than the threshold', () => {
    const list = records([
      ...step(0, 1, 4, 'click', 1.5),
      { t: 3, kind: 'busy', busy: ['.spinner'] },
      { t: 3.2, kind: 'busy', busy: [] },
    ]);
    assert.equal(checkHolds(list, 0).ok, false);
    assert.match(checkHolds(list, 0).details[0]!, /\.spinner shown for 200 ms of its 1\.5 s hold/);
    assert.equal(checkHolds(list, 0.25).ok, true);
  });

  it('passes a busy state that clears before the hold begins', () => {
    const list = records([
      ...step(0, 1, 4, 'click', 1.5),
      { t: 1.2, kind: 'busy', busy: ['.spinner'] },
      { t: 2.4, kind: 'busy', busy: [] },
    ]);
    assert.equal(checkHolds(list, 0).ok, true);
  });
});

describe('checkLoading', () => {
  it("fails a busy state shown in the tail, after the last step's end", () => {
    // The take films until its end record, and the still is drawn there.
    const check = checkLoading(
      records([
        ...step(0, 1, 5),
        { t: 5.4, kind: 'busy', busy: ['.loading'] },
        { t: 6.2, kind: 'end', ok: true },
      ]),
      0,
    );
    assert.equal(check.ok, false);
    assert.match(check.details[0]!, /\.loading shown for 800 ms at 5\.40 s/);
  });

  it('passes a busy state that clears before the end record', () => {
    const list = records([
      ...step(0, 1, 5),
      { t: 5.4, kind: 'busy', busy: ['.loading'] },
      { t: 5.4, kind: 'busy', busy: [] },
      { t: 6.2, kind: 'end', ok: true },
    ]);
    assert.equal(checkLoading(list, 0).ok, true);
  });

  it('a busy state after the end record is not filmed', () => {
    const list = records([
      ...step(0, 1, 5),
      { t: 6.2, kind: 'end', ok: true },
      { t: 6.5, kind: 'busy', busy: ['.x'] },
    ]);
    assert.equal(checkLoading(list, 0).ok, true);
  });
});

describe('busy state check coverage', () => {
  const take = { t: 0, kind: 'take', title: 'Demo', window: { width: 10, height: 10, scale: 1 } };
  const end = { t: 2, kind: 'end', ok: true };

  it('distinguishes configured, unconfigured, and older takes', () => {
    const configured = checkBusyStates(
      records([{ ...take, busy_selectors: ['.spinner'] }, end]),
      0,
    );
    assert.ok(configured.every((check) => check.ok && check.applicable !== false));
    const unconfigured = checkBusyStates(records([{ ...take, busy_selectors: [] }, end]), 0);
    assert.ok(
      unconfigured.every(
        (check) => check.applicable === false && check.summary.includes('no busy selectors'),
      ),
    );
    const older = checkBusyStates(records([take, end]), 0);
    assert.ok(
      older.every(
        (check) => check.applicable === false && check.summary.includes('does not record'),
      ),
    );
  });

  it('reports loading on an older take when its track contains matching states', () => {
    const busy = { t: 1, kind: 'busy', busy: ['.spinner'] };
    const checks = checkBusyStates(records([take, busy, end]), 0);
    assert.equal(checks.find((check) => check.name === 'loading')?.ok, false);
  });
});

describe('checkCaptions', () => {
  it('fails a caption the next one cuts short of the minimum', () => {
    const check = checkCaptions(
      stageOf({
        captions: [
          { t0: 1, t1: 2, text: 'one' },
          { t0: 2, t1: 9, text: 'two' },
        ],
      }),
      [],
      CAPTION_SECONDS,
    );
    assert.equal(check.ok, false);
    assert.deepEqual(check.details, ['"one" shows for 1.00 s']);
  });

  it('passes a caption the end of the take cuts short', () => {
    const check = checkCaptions(
      stageOf({ captions: [{ t0: 8.5, t1: 10, text: 'last' }] }),
      [],
      CAPTION_SECONDS,
    );
    assert.equal(check.ok, true, check.details.join('; '));
  });

  it('fails a caption drawn over the cursor', () => {
    const drawn: CompositeEntry[] = [
      {
        frame: 60,
        t: 1,
        window: { x: 0, y: 0, w: 400, h: 300 },
        tip: { x: 50, y: 310 },
        caption: { x: 0, y: 300, w: 200, h: 20 },
        badges: [],
      },
    ];
    const check = checkCaptions(
      stageOf({ captions: [{ t0: 1, t1: 4, text: 'one' }] }),
      drawn,
      CAPTION_SECONDS,
    );
    assert.deepEqual(check.details, ['a caption covers the cursor at frame 60']);
  });

  it('with overlays off, fails any caption drawn and passes none', () => {
    const drawn: CompositeEntry[] = [
      { frame: 0, t: 0, window: null, tip: null, caption: null, badges: [] },
    ];
    assert.equal(checkCaptions(stageOf({ overlays: false }), drawn, 2.5).ok, true);
    const shown = [{ ...drawn[0]!, caption: { x: 0, y: 0, w: 1, h: 1 } }];
    assert.equal(checkCaptions(stageOf({ overlays: false }), shown, 2.5).ok, false);
  });
});

describe('captionMinSeconds', () => {
  it("is the scenario's minimum when it sets one", () => {
    assert.equal(
      captionMinSeconds({
        t: 0,
        kind: 'take',
        title: '',
        window: { width: 1, height: 1, scale: 1 },
        captions: { min_seconds: 4 },
      }),
      4,
    );
  });

  it('is the one default the stage and the check share when it does not', () => {
    const take = {
      t: 0,
      kind: 'take' as const,
      title: '',
      window: { width: 1, height: 1, scale: 1 },
    };
    assert.equal(captionMinSeconds(take), CAPTION_SECONDS);
  });
});

/** A machine with names no real one here has. */
const MACHINE = {
  home: '/Users/quill',
  user: 'quill',
  host: 'inkwell',
  cwd: '/Users/quill/code/notes-app',
};

describe('hygieneRules', () => {
  const broken = (text: string, deny: string[] = []): string[] =>
    hygieneRules(deny, MACHINE)
      .filter((rule) => rule.pattern.test(text))
      .map((rule) => rule.name);

  it('deny the home directory and any home path', () => {
    assert.ok(broken('opened /Users/quill/notes.md').includes('the home directory'));
    assert.ok(broken('opened /home/runner/work').includes('a path under /Users or /home'));
  });

  it("deny the working directory's path from home, as ~ shows it", () => {
    assert.ok(broken('~/code/notes-app/README.md').includes('the working directory'));
  });

  it('deny the user name whatever its case, as a word of its own', () => {
    assert.ok(broken('by QUILL').includes('the user name'));
    assert.ok(!broken('by jquill').includes('the user name'));
  });

  it('deny the host name as a word and still match a local hostname', () => {
    assert.ok(broken('on Inkwell.local').includes('the host name'));
    assert.deepEqual(broken('view inkWELLness records'), []);
    assert.deepEqual(broken('list inkwell-app files'), []);
  });

  it('ignore empty machine names', () => {
    const rules = hygieneRules([], { ...MACHINE, user: '', host: '' });
    assert.deepEqual(hygieneBreaks('plain text', rules, []), []);
  });

  it('deny words named in the scenario', () => {
    assert.ok(broken('codename Lark', ['lark']).includes('"lark"'));
  });

  it("deny an agent's worktree", () => {
    assert.ok(broken('.claude/worktrees/x').includes("an agent's worktree"));
  });

  it('take a one-part path from home as too common to deny', () => {
    const rules = hygieneRules([], { ...MACHINE, cwd: '/Users/quill/src' });
    assert.ok(!rules.some((rule) => rule.name === 'the working directory'));
  });
});

describe('hygieneBreaks', () => {
  // A public file's authorship line.
  const author = '{ name="Ada Quill", email="ada@example.com" }';
  const rules = hygieneRules([], MACHINE);
  const broken = (text: string, allowed: string[]): string[] =>
    hygieneBreaks(text, rules, allowed).map((found) => found.name);

  it('pass a name inside an allowed string', () => {
    const text = `authors = [\n    ${author},\n]`;
    assert.ok(broken(text, []).includes('the user name'));
    assert.deepEqual(broken(text, [author]), []);
  });

  it('fail the same name outside the allowed string, at its index', () => {
    const text = `authors = [\n    ${author},\n]\nopened by quill`;
    const found = hygieneBreaks(text, rules, [author]).filter(
      (each) => each.name === 'the user name',
    );
    assert.deepEqual(
      found.map((each) => each.index),
      [text.lastIndexOf('quill')],
    );
  });

  it('fail a home path an allowed string covers', () => {
    const text = 'opened /Users/quill/notes.md';
    assert.ok(broken(text, [text]).includes('the home directory'));
    assert.ok(!broken(text, [text]).includes('the user name'));
  });

  it('mask only the exact string, so a near copy still fails', () => {
    assert.ok(broken(author.toUpperCase(), [author]).includes('the user name'));
  });
});

describe('checkHygiene', () => {
  it("reads the page's text dumps and the stage's own words", () => {
    const check = checkHygiene(
      records([{ t: 1, kind: 'text', step: 0, when: 'after', title: 'Notes', text: 'plain' }]),
      stageOf({ title: 'by quill' }),
      { deny: [], allow: [] },
      hygieneRules([], MACHINE),
    );
    assert.equal(check.ok, false);
    assert.match(check.details[0]!, /^the stage's own words: the user name/);
  });
});

describe('checkCursor', () => {
  const FPS = 60;
  const target = { t: 1, t1: 2, step: 0, name: 'row(x)', rect: { x: 0, y: 0, w: 100, h: 20 } };
  /** Stage data whose modelled pointer rests on the target from 0.5 s. */
  const stage = stageOf({
    duration: 3,
    pointer: [{ t: 0.5, x: 10, y: 10 }],
    targets: [target],
  } as Partial<StageData>);
  const press = { t: 1.2, kind: 'input', type: 'mousedown', trusted: true, x: 10, y: 10 };
  /** The stage page's measurement of the drawn cursor, on the frame before the press's. */
  const drawn: CompositeEntry[] = [
    {
      frame: 70,
      t: 70 / FPS,
      tip: { x: 10, y: 10 },
      window: { x: 0, y: 0, w: 400, h: 300 },
      caption: null,
      badges: [],
    },
  ];

  it('passes a take that clicks nothing as not applicable, saying so', () => {
    const list = records([...step(0, 1, 1.5, 'key'), { t: 1.1, kind: 'input', type: 'keydown' }]);
    const check = checkCursor(list, stage, [], FPS, 0.5);
    assert.equal(check.ok, true);
    assert.match(check.summary, /^not applicable: no clicks to check/);
  });

  it('passes a click whose cursor is on its target, modelled and drawn', () => {
    const check = checkCursor(records([...step(0, 1, 1.5), press]), stage, drawn, FPS, 0.5);
    assert.equal(check.ok, true, check.details.join('\n'));
    assert.match(check.summary, /^1 clicks, the cursor on its target at 1/);
  });

  it('fails a click with no drawn cursor measured', () => {
    const check = checkCursor(records([...step(0, 1, 1.5), press]), stage, [], FPS, 0.5);
    assert.equal(check.ok, false);
    assert.match(check.details.join('\n'), /the drawn cursor is at nowhere/);
  });

  it('fails a click step whose press the page never saw', () => {
    const check = checkCursor(records(step(0, 1, 1.5)), stage, drawn, FPS, 0.5);
    assert.equal(check.ok, false);
    assert.match(check.details.join('\n'), /1 click steps, and the page saw 0 presses/);
  });
});

describe('checkFrames', () => {
  it('fails a take that captured zero footage frames', () => {
    const check = checkFrames(stageOf({ frames: [] }), 'master.mp4', 60, 120);
    assert.equal(check.ok, false);
    assert.match(check.summary, /0 captured frames/);
  });
});

describe('checkCaptions selective studio override', () => {
  it('passes with no drawn captions when stage.captions is false even if video.overlays is true', () => {
    const s = stageOf({
      overlays: true,
      studio: {
        style: 'studio',
        backdrop: 'mist',
        padding: 36,
        captions: false,
        badges: true,
        chapters: false,
        title: false,
        cursorIdleSeconds: null,
      },
      captions: [{ t0: 0.5, t1: 3, text: 'suppressed' }],
    });
    const check = checkCaptions(s, [], 2.5);
    assert.equal(check.ok, true);
    assert.match(check.summary, /text overlays off/);
  });
});

describe('checkHygiene callout scanning', () => {
  it('flags denied words appearing in callout eyebrow, wordmark, title, or body', () => {
    const s = stageOf({
      callouts: [
        {
          t0: 0,
          t1: 2,
          eyebrow: 'PRIVATE',
          wordmark: 'SecretBrand',
          title: 'SecretCorp overview',
          body: 'Internal preview',
          position: 'center',
          surface: 'glass',
          size: 'medium',
          fadeIn: 0.3,
          fadeOut: 0.3,
        },
      ],
    });
    const check = checkHygiene(
      records([{ t: 0, kind: 'text', step: 0, when: 'after-wait', title: 'ok', text: 'clean' }]),
      s,
      { deny: ['SecretCorp', 'SecretBrand'], allow: [] },
    );
    assert.equal(check.ok, false);
    assert.match(check.details.join('\n'), /SecretCorp/);
    assert.match(check.details.join('\n'), /SecretBrand/);
  });
});
