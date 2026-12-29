/**
 * src/core/overlays.ts: the stage's states as pure functions of time, and the rule that
 * two times with one `stateKey` draw one picture, which `eventTimes` and `verify` rely on.
 * Ported from gui-demo's `tests/overlays.test.mjs`; `tests/gui-demo-pins.test.ts` pins
 * the values themselves to gui-demo's.
 */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  cursorAt,
  eventTimes,
  frameAt,
  LOOK,
  type StageData,
  stageSize,
  stateAt,
  stateKey,
} from '../src/core/overlays.js';

function stage(over: Partial<StageData> = {}): StageData {
  return {
    title: 't',
    overlays: true,
    window: { width: 400, height: 300, scale: 2 },
    duration: 4,
    frames: [
      { t: 0, file: 'frames/0.png', content: 0 },
      { t: 1, file: 'frames/1.png', content: 1 },
    ],
    pointer: [],
    clicks: [],
    keys: [],
    captions: [],
    zooms: [],
    chapters: [],
    targets: [],
    look: LOOK,
    ...over,
  };
}

describe('frameAt', () => {
  const frames = [{ t: 0.5 }, { t: 1 }, { t: 2 }];
  it('is -1 before the first frame', () => {
    assert.equal(frameAt(frames, 0.4), -1);
  });
  it('is the last frame at or before the time', () => {
    assert.equal(frameAt(frames, 0.5), 0);
    assert.equal(frameAt(frames, 1.99), 1);
    assert.equal(frameAt(frames, 2), 2);
    assert.equal(frameAt(frames, 99), 2);
  });
  it('is -1 with no frames', () => {
    assert.equal(frameAt([], 1), -1);
  });
});

describe('cursorAt', () => {
  it('is null with no pointer samples', () => {
    assert.equal(cursorAt(stage(), 1), null);
  });

  it('rests at the earlier sample across a long gap', () => {
    const s = stage({
      pointer: [
        { t: 0, x: 10, y: 10, cursor: 'default' },
        { t: 1, x: 200, y: 100, cursor: 'default' },
      ],
    });
    assert.deepEqual(cursorAt(s, 0.5), { x: 10, y: 10, kind: 'arrow' });
    assert.deepEqual(cursorAt(s, 1), { x: 200, y: 100, kind: 'arrow' });
  });

  it('moves part-way between samples that are close in time', () => {
    const s = stage({
      pointer: [
        { t: 0, x: 0, y: 0, cursor: 'default' },
        { t: 0.02, x: 10, y: 20, cursor: 'default' },
      ],
    });
    assert.deepEqual(cursorAt(s, 0.01), { x: 5, y: 10, kind: 'arrow' });
  });

  it('snaps to the device-pixel grid', () => {
    const s = stage({
      pointer: [
        { t: 0, x: 0, y: 0, cursor: 'default' },
        { t: 0.02, x: 1, y: 0, cursor: 'default' },
      ],
    });
    // Scale 2: the grid is half a CSS pixel, so a third of a pixel lands on a half.
    const at = cursorAt(s, 0.02 / 3);
    assert.equal(at?.x, 0.5);
  });

  it('names the cursor kind from the CSS cursor under it', () => {
    const kind = (cursor: string): string | undefined =>
      cursorAt(stage({ pointer: [{ t: 0, x: 1, y: 1, cursor }] }), 0)?.kind;
    assert.equal(kind('pointer'), 'hand');
    assert.equal(kind('text'), 'text');
    assert.equal(kind('default'), 'arrow');
    assert.equal(kind('col-resize'), 'arrow');
  });
});

describe('stateAt and stateKey', () => {
  it('changes once when the cursor leaves the filmed content, and again when it returns', () => {
    // From a native 1200px-wide take: the tip jumped from x=1123 to x=1206, then
    // moved further right. Its lossless master changes on the exit, not during the overshoot.
    const s = stage({
      window: { width: 1200, height: 820, scale: 2 },
      windowFrame: { top: 32, bars: [] },
      duration: 5,
      frames: [],
      pointer: [1123, 1206, 1269.5, 1389, 1203, 1198].map((x, t) => ({
        t,
        x,
        y: 150,
        cursor: 'default',
      })),
    });
    assert.deepEqual(eventTimes(s, 1), [1, 4, 5]);
    assert.equal(stateAt(s, 1).cursor, null);
    assert.equal(stateAt(s, 4).cursor?.x, 1203, 'the shadow still overlaps the right edge');
    assert.equal(cursorAt(s, 3)?.x, 1389, 'the raw track still has the offscreen motion');
  });

  it('clips each cursor by its drawing and shadow, inside the zoomed content', () => {
    // At full zoom the visible content covers x=100..300, y=75..225. The title bar
    // sits above this clip and cannot expose an otherwise-hidden sprite.
    const s = stage({
      windowFrame: { top: 32, bars: [] },
      zooms: [{ t0: 0, t1: 4, rect: { x: 195, y: 145, w: 10, h: 10 }, scale: 2 }],
    });
    const draw = (cursor: string, x: number, y: number) =>
      stateAt({ ...s, pointer: [{ t: 0, x, y, cursor }] }, 2).cursor;
    assert.equal(draw('default', 307, 150), null);
    assert.equal(draw('pointer', 307, 150)?.kind, 'hand');
    assert.equal(draw('text', 200, 234)?.kind, 'text');
    assert.equal(draw('text', 200, 245), null);
    assert.equal(draw('default', 93, 150)?.kind, 'arrow');
    assert.equal(draw('default', 60, 150), null);
    assert.equal(draw('default', 200, 34), null);
  });

  it("a click's ripple is drawn for a while and then gone", () => {
    const s = stage({ clicks: [{ t: 1, x: 5, y: 5 }] });
    assert.equal(stateAt(s, 0.9).ripples.length, 0);
    assert.equal(stateAt(s, 1.1).ripples.length, 1);
    assert.equal(stateAt(s, 3).ripples.length, 0);
  });

  it('a caption fades in, holds, and is gone after its end', () => {
    const s = stage({ captions: [{ t0: 1, t1: 3, text: 'hi' }] });
    assert.equal(stateAt(s, 0.5).caption, null);
    assert.equal(stateAt(s, 2).caption?.text, 'hi');
    assert.equal(stateAt(s, 2).caption?.opacity, 1);
    assert.equal(stateAt(s, 3.5).caption, null);
  });

  it("a caption's fade is the stage's look, which the captions.fade setting sets", () => {
    const quick = stage({ captions: [{ t0: 1, t1: 3, text: 'hi' }] });
    const slow = stage({
      captions: [{ t0: 1, t1: 3, text: 'hi' }],
      look: { ...LOOK, caption: { fade: 1 } },
    });
    assert.equal(stateAt(quick, 1.5).caption?.opacity, 1);
    assert.ok((stateAt(slow, 1.5).caption?.opacity ?? 1) < 1);
  });

  it('with overlays off, no caption, key badge, or chapter is drawn', () => {
    const s = stage({
      overlays: false,
      captions: [{ t0: 1, t1: 3, text: 'hi' }],
      keys: [{ t: 1, label: 'P' }],
      chapters: [{ t: 0.5, title: 'A' }],
    });
    const state = stateAt(s, 1.5);
    assert.equal(state.caption, null);
    assert.deepEqual(state.badges, []);
    assert.equal(state.chapter, '');
  });

  it('the chapter is the newest one begun', () => {
    const s = stage({
      chapters: [
        { t: 0.5, title: 'A' },
        { t: 2, title: 'B' },
      ],
    });
    assert.equal(stateAt(s, 0).chapter, '');
    assert.equal(stateAt(s, 1).chapter, 'A');
    assert.equal(stateAt(s, 3).chapter, 'B');
  });

  it('a zoom ends back at identity', () => {
    const s = stage({
      zooms: [{ t0: 1, t1: 2, rect: { x: 100, y: 100, w: 100, h: 100 }, scale: 2 }],
    });
    assert.deepEqual(stateAt(s, 0).zoom, { scale: 1, x: 0, y: 0 });
    assert.ok(stateAt(s, 1.8).zoom.scale > 1);
    assert.deepEqual(stateAt(s, 3.5).zoom, { scale: 1, x: 0, y: 0 });
  });

  it('a frame with the bytes of an earlier one shows that earlier picture', () => {
    const s = stage({
      frames: [
        { t: 0, file: 'a', content: 0 },
        { t: 1, file: 'b', content: 1 },
        { t: 2, file: 'c', content: 0 },
      ],
    });
    assert.equal(stateAt(s, 2.5).frame, 2);
    assert.equal(stateAt(s, 2.5).seen, 0);
    assert.equal(stateKey(stateAt(s, 0.5)), stateKey(stateAt(s, 2.5)));
    assert.notEqual(stateKey(stateAt(s, 0.5)), stateKey(stateAt(s, 1.5)));
  });

  it('the key ignores which frame is drawn but not what shows', () => {
    const a = stateAt(stage(), 0.5);
    const b = { ...a, frame: a.frame + 5 };
    assert.equal(stateKey(a), stateKey(b));
    assert.notEqual(stateKey(a), stateKey({ ...a, chapter: 'x' }));
  });

  it('titleBar is -1 without a window frame and indexes the bars with one', () => {
    assert.equal(stateAt(stage(), 1).titleBar, -1);
    const s = stage({
      windowFrame: {
        top: 28,
        bars: [
          { t: 0, file: 'bar0' },
          { t: 2, file: 'bar1' },
        ],
      },
    });
    assert.equal(stateAt(s, 1).titleBar, 0);
    assert.equal(stateAt(s, 2.5).titleBar, 1);
  });
});

describe('eventTimes', () => {
  const fps = 20;

  it('a still stage has none', () => {
    assert.deepEqual(eventTimes(stage({ frames: [{ t: 0, file: 'a', content: 0 }] }), fps), []);
  });

  it('a new frame is an event at the first output frame at or after it', () => {
    assert.deepEqual(eventTimes(stage(), fps), [1]);
  });

  it('identical pictures yield none', () => {
    const s = stage({
      frames: [
        { t: 0, file: 'a', content: 0 },
        { t: 1, file: 'b', content: 0 },
      ],
    });
    assert.deepEqual(eventTimes(s, fps), []);
  });

  it('a change in any one drawn element yields an event', () => {
    const base = stage({ frames: [{ t: 0, file: 'a', content: 0 }] });
    const changes: Record<string, Partial<StageData>> = {
      pointer: {
        pointer: [
          { t: 0, x: 1, y: 1, cursor: 'default' },
          { t: 2, x: 5, y: 5, cursor: 'default' },
        ],
      },
      click: { clicks: [{ t: 2, x: 5, y: 5 }] },
      key: { keys: [{ t: 2, label: 'T' }] },
      caption: { captions: [{ t0: 2, t1: 3, text: 'x' }] },
      chapter: { chapters: [{ t: 2, title: 'x' }] },
      zoom: { zooms: [{ t0: 2, t1: 3, rect: { x: 50, y: 50, w: 50, h: 50 }, scale: 2 }] },
      titleBar: {
        windowFrame: {
          top: 20,
          bars: [
            { t: 0, file: 'a' },
            { t: 2, file: 'b' },
          ],
        },
      },
    };
    for (const [name, over] of Object.entries(changes)) {
      const times = eventTimes({ ...base, ...over }, fps);
      assert.ok(times.length > 0, `${name} yields an event`);
      assert.ok(
        times.every((t) => t >= 2 && t <= base.duration),
        `${name} events fall at or after the change`,
      );
    }
  });

  it('the last output frame is asked for at the duration itself', () => {
    const s = stage({ duration: 1.01, captions: [{ t0: 0.2, t1: 5, text: 'x' }] });
    assert.ok(eventTimes(s, fps).every((t) => t <= s.duration));
  });
});

describe('stageSize', () => {
  it('with overlays off, is the window alone, its title bar included', () => {
    const framed = stage({ overlays: false, windowFrame: { top: 28, bars: [] } });
    assert.deepEqual(stageSize(framed), { width: 400, height: 328 });
  });

  it('is the window plus margins, rounded up to even numbers', () => {
    const { width, height } = stageSize(stage({ window: { width: 401, height: 301, scale: 1 } }));
    assert.equal(width % 2, 0);
    assert.equal(height % 2, 0);
    assert.ok(width > 401 && height > 301);
  });

  it("grows by the title bar's height when the window frame is drawn", () => {
    const plain = stageSize(stage());
    const framed = stageSize(stage({ windowFrame: { top: 28, bars: [] } }));
    assert.equal(framed.width, plain.width);
    assert.equal(framed.height - plain.height, 28);
  });

  it('an odd title bar still gives an even height', () => {
    const framed = stageSize(stage({ windowFrame: { top: 27, bars: [] } }));
    assert.equal(framed.height % 2, 0);
  });
});

describe('studio stage', () => {
  const studioConfig = (
    over: Partial<NonNullable<StageData['studio']>> = {},
  ): NonNullable<StageData['studio']> => ({
    style: 'studio',
    backdrop: 'mist',
    padding: 36,
    captions: null,
    badges: null,
    chapters: null,
    title: null,
    cursorIdleSeconds: null,
    ...over,
  });

  it('sizes margins for studio padding, captions, chapters, and bare backdrop', () => {
    const plain = stage({ studio: studioConfig() });
    assert.deepEqual(stageSize(plain), { width: 472, height: 380 });
    const withCaptions = stage({
      studio: studioConfig(),
      captions: [{ t0: 0.5, t1: 3, text: 'Hello' }],
    });
    assert.deepEqual(stageSize(withCaptions), { width: 472, height: 410 });
    const withChapter = stage({
      studio: studioConfig(),
      chapters: [{ t: 0, title: 'Overview' }],
    });
    assert.deepEqual(stageSize(withChapter), { width: 472, height: 396 });
    const bare = stage({
      studio: studioConfig({ backdrop: 'none' }),
      captions: [{ t0: 0.5, t1: 3, text: 'Hello' }],
    });
    assert.deepEqual(stageSize(bare), { width: 400, height: 300 });
  });

  it('hides an unmoved cursor, fades in on motion, dips on click, and fades out when idle or typing', () => {
    const s = stage({
      duration: 6,
      studio: studioConfig({ keydownTimes: [2.2] }),
      pointer: [
        { t: 0, x: 200, y: 150, cursor: 'default' },
        { t: 1.0, x: 210, y: 150, cursor: 'pointer' },
        { t: 1.2, x: 220, y: 150, cursor: 'pointer' },
      ],
      clicks: [{ t: 1.25, x: 220, y: 150 }],
    });
    // Parked at t=0 without motion yet: hidden.
    assert.equal(stateAt(s, 0.5).cursor, null);
    // Fading in as motion begins.
    const fadeIn = stateAt(s, 1.02).cursor;
    assert.ok(fadeIn !== null && (fadeIn.opacity ?? 1) < 1);
    // Full opacity and press-dip at click.
    const pressed = stateAt(s, 1.27).cursor;
    assert.equal(pressed?.opacity, undefined);
    assert.equal(pressed?.scale, 0.86);
    assert.equal(stateAt(s, 1.33).cursor?.scale, 0.93);
    assert.equal(stateAt(s, 1.4).cursor?.scale, undefined);
    // Keydown at 2.2 accelerates hide to 2.55 + 0.25 = 2.8.
    assert.ok((stateAt(s, 2.65).cursor?.opacity ?? 1) < 1);
    assert.equal(stateAt(s, 2.9).cursor, null);
  });

  it('keeps held key badges lit until release and fades studio badges out before hold_end', () => {
    const s = stage({
      duration: 5,
      studio: studioConfig(),
      keys: [
        { t: 1.0, until: 2.5, label: 'Shift' },
        { t: 4.3, label: 'T' },
      ],
    });
    assert.deepEqual(stateAt(s, 1.5).badges, [{ label: 'Shift', opacity: 1, held: true }]);
    assert.equal(stateAt(s, 2.6).badges[0]?.held, undefined);
    assert.ok((stateAt(s, 2.6).badges[0]?.opacity ?? 0) > 0);
    assert.equal(stateAt(s, 2.9).badges.length, 0);
    // Badge pressed near the end finishes fading out cleanly by `duration` so hold_end never freezes it.
    assert.ok(stateAt(s, 4.6).badges.length === 1);
    assert.deepEqual(stateAt(s, 5).badges, []);
  });

  it('supports selective overlay toggles independently of video.overlays', () => {
    const s = stage({
      overlays: false,
      studio: studioConfig({ badges: true, captions: false, chapters: false }),
      keys: [{ t: 1, label: 'T' }],
      captions: [{ t0: 1, t1: 3, text: 'hidden' }],
      chapters: [{ t: 0.5, title: 'hidden' }],
    });
    const state = stateAt(s, 1.3);
    assert.equal(state.badges.length, 1);
    assert.equal(state.caption, null);
    assert.equal(state.chapter, '');
  });

  it('fades callouts in and out, keeps frame-0 and outro cards solid, and omits inactive callouts', () => {
    const s = stage({
      duration: 6,
      studio: studioConfig(),
      callouts: [
        {
          t0: 0,
          t1: 1.5,
          eyebrow: 'INTRO',
          title: 'Clean Title',
          position: 'center',
          surface: 'backdrop',
          size: 'large',
          fadeIn: 0,
          fadeOut: 0.4,
        },
        {
          t0: 2.0,
          t1: 4.0,
          title: 'Frosted Pane',
          body: 'Explains the view.',
          position: 'lower-center',
          surface: 'glass',
          size: 'medium',
          fadeIn: 0.4,
          fadeOut: 0.4,
        },
        {
          t0: 5.0,
          t1: 6.0,
          title: 'Outro',
          position: 'center',
          surface: 'backdrop',
          size: 'large',
          fadeIn: 0.3,
          fadeOut: 0,
        },
      ],
    });
    // Intro starts at full opacity on frame 0 and fades out smoothly.
    assert.equal(stateAt(s, 0).callout?.opacity, 1);
    assert.equal(stateAt(s, 0).callout?.surface, 'backdrop');
    assert.ok((stateAt(s, 1.35).callout?.opacity ?? 1) < 1);
    // Inactive gap omits `callout` from StageState entirely.
    assert.equal('callout' in stateAt(s, 1.7), false);
    // Translucent pane fades in, holds at 1, and fades out.
    assert.ok((stateAt(s, 2.1).callout?.opacity ?? 1) < 1);
    assert.equal(stateAt(s, 3.0).callout?.opacity, 1);
    assert.equal(stateAt(s, 3.0).callout?.body, 'Explains the view.');
    assert.ok((stateAt(s, 3.85).callout?.opacity ?? 1) < 1);
    // Outro with fadeOut: 0 stays solid at `duration` so `hold_end` keeps it on screen.
    assert.equal(stateAt(s, 6.0).callout?.title, 'Outro');
    assert.equal(stateAt(s, 6.0).callout?.opacity, 1);
    // `stage.callouts: false` suppresses callouts without changing the take.
    const suppressed = { ...s, studio: studioConfig({ callouts: false }) };
    assert.equal('callout' in stateAt(suppressed, 3.0), false);
    // Callout changes register as eventTimes.
    const times = eventTimes(s, 20);
    assert.ok(times.some((t) => t >= 2 && t <= 4));
  });

  it('ignores hidden footage and overlay updates behind an opaque full-stage backdrop callout', () => {
    const s = stage({
      duration: 2,
      frames: [
        { t: 0.05, file: 'frames/0.png', content: 0 },
        { t: 0.4, file: 'frames/1.png', content: 1 },
      ],
      studio: studioConfig(),
      callouts: [
        {
          t0: 0,
          t1: 1.5,
          title: 'Intro',
          position: 'center',
          surface: 'backdrop',
          size: 'large',
          fadeIn: 0,
          fadeOut: 0.4,
        },
      ],
    });
    // Between t=0 and t=1.1 the backdrop callout is fully opaque (opacity === 1), so footage
    // frames arriving at t=0.05 and t=0.4 cannot change any pixel and produce no eventTimes.
    assert.equal(stateKey(stateAt(s, 0)), stateKey(stateAt(s, 0.5)));
    const times = eventTimes(s, 20);
    assert.ok(
      times.every((t) => t > 1.0),
      `expected no events during opaque backdrop, got ${JSON.stringify(times)}`,
    );
  });
});
