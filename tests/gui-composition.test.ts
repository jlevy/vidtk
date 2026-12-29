/**
 * src/core/composition.ts: a take's track becomes the stage's data. The fixture is a take
 * directory written here: a hand-made track and a few small frame files. Without a zoom
 * nothing decodes a frame; the zoom tests make real frames with ffmpeg, and skip without
 * it. Ported from gui-demo's `tests/composition.test.mjs`, with the restyling options
 * vidtk added.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import {
  type ComposeOptions,
  composeStage,
  damageBetween,
  parsePpm,
} from '../src/core/composition.js';
import type { StageData } from '../src/core/overlays.js';
import { whichProgram } from '../src/core/tools.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-composition-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** Tiny stand-ins for frame files: composeStage hashes bytes and never decodes them. */
const BYTES = {
  a: Buffer.from('frame-a-bytes'),
  b: Buffer.from('frame-b-bytes'),
  bar: Buffer.from('bar-bytes'),
};

const TAKE = {
  t: 0,
  kind: 'take',
  title: 'Fixture',
  window: { width: 100, height: 80, scale: 2 },
};
const END = { t: 10, kind: 'end' };

/** Write a take directory and compose it. */
function compose(
  records: Record<string, unknown>[],
  files: Record<string, Buffer>,
  { take, options }: { take?: Record<string, unknown>; options?: ComposeOptions } = {},
): StageData {
  const dir = mkdtempSync(join(root, 'take-'));
  mkdirSync(join(dir, 'frames'));
  for (const [name, bytes] of Object.entries(files)) {
    writeFileSync(join(dir, 'frames', name), bytes);
  }
  const lines = [take ?? TAKE, ...records].map((record) => JSON.stringify(record));
  writeFileSync(join(dir, 'track.jsonl'), `${lines.join('\n')}\n`);
  return composeStage(dir, options ?? {});
}

describe('composeStage frames', () => {
  it('drops a frame whose bytes repeat the one before', () => {
    const stage = compose(
      [
        { t: 0.1, kind: 'frame', file: '1.png' },
        { t: 0.5, kind: 'frame', file: '2.png' },
        { t: 0.9, kind: 'frame', file: '3.png' },
        END,
      ],
      { '1.png': BYTES.a, '2.png': BYTES.a, '3.png': BYTES.b },
    );
    assert.deepEqual(
      stage.frames.map((frame) => frame.t),
      [0.1, 0.9],
    );
  });

  it("a frame that returns to earlier bytes has that frame's content index", () => {
    const stage = compose(
      [
        { t: 0.1, kind: 'frame', file: '1.png' },
        { t: 0.5, kind: 'frame', file: '2.png' },
        { t: 0.9, kind: 'frame', file: '3.png' },
        END,
      ],
      { '1.png': BYTES.a, '2.png': BYTES.b, '3.png': BYTES.a },
    );
    assert.deepEqual(
      stage.frames.map((frame) => frame.content),
      [0, 1, 0],
    );
  });

  it("a frame from before the take's clock shows from its start", () => {
    const stage = compose([{ t: -0.3, kind: 'frame', file: '1.png' }, END], { '1.png': BYTES.a });
    assert.equal(stage.frames[0]?.t, 0);
  });

  it('uses a recorded picture hash, or sha256, instead of reading the file', () => {
    const stage = compose(
      [
        { t: 0, kind: 'frame', file: 'missing-1.png', sha256: 'x' },
        { t: 1, kind: 'frame', file: 'missing-2.png', sha256: 'x' },
        { t: 2, kind: 'frame', file: 'missing-3.png', sha256: 'y', picture: 'x' },
        END,
      ],
      {},
    );
    assert.equal(stage.frames.length, 1, 'a picture that decodes alike is the same picture');
  });

  it('refuses a track with no end record', () => {
    assert.throws(
      () => compose([{ t: 0, kind: 'frame', file: '1.png' }], { '1.png': BYTES.a }),
      /no take or no end/,
    );
  });
});

describe('composeStage annotations', () => {
  it("a key step's badge is placed at the keydown the page saw", () => {
    const stage = compose(
      [
        { t: 1, kind: 'step', phase: 'begin', step: 0, verb: 'key', argument: 'T' },
        { t: 1.2, kind: 'input', type: 'keydown' },
        { t: 1.4, kind: 'step', phase: 'end', step: 0 },
        { t: 2, kind: 'step', phase: 'begin', step: 1, verb: 'key', argument: 'Q' },
        { t: 3, kind: 'step', phase: 'end', step: 1 },
        END,
      ],
      {},
    );
    // The second key step's page saw no keydown, so it gets no badge.
    assert.deepEqual(stage.keys, [{ t: 1.2, label: 'T' }]);
  });

  it('records held key release time on `keys` and keydown times on `studio`', () => {
    const stage = compose(
      [
        {
          t: 1,
          kind: 'step',
          phase: 'begin',
          step: 0,
          verb: 'key',
          argument: 'Shift',
          held_seconds: 1.5,
        },
        { t: 1.05, kind: 'input', type: 'keydown', key: 'Shift' },
        { t: 2.6, kind: 'input', type: 'keyup', key: 'Shift' },
        { t: 2.7, kind: 'step', phase: 'end', step: 0 },
        END,
      ],
      {},
      {
        options: {
          stage: {
            style: 'studio',
            backdrop: 'mist',
            padding: 36,
            captions: null,
            badges: null,
            chapters: null,
            title: null,
            cursorIdleSeconds: null,
          },
        },
      },
    );
    assert.deepEqual(stage.keys, [{ t: 1.05, until: 2.6, label: 'Shift' }]);
    assert.deepEqual(stage.studio?.keydownTimes, [1.05]);
  });

  it('composes step-scoped, timed, persistent, replaced, and dismissed callouts', () => {
    const stage = compose(
      [
        { t: 0.5, kind: 'callout', step: 0, title: 'Step scoped' },
        { t: 2.0, kind: 'step', phase: 'end', step: 0 },
        {
          t: 2.5,
          kind: 'callout',
          step: 1,
          title: 'Timed',
          seconds: 1.5,
          surface: 'scrim',
          size: 'xlarge',
          radius: 8,
        },
        { t: 5.0, kind: 'step', phase: 'end', step: 1 },
        { t: 5.0, kind: 'callout', step: 2, title: 'Persistent', persist: true, fade_out: 0.4 },
        { t: 7.0, kind: 'callout', step: 3, out: true },
        { t: 8.0, kind: 'callout', step: 4, title: 'First', persist: true },
        {
          t: 9.0,
          kind: 'callout',
          step: 5,
          title: 'Replacement',
          surface: 'backdrop',
          fade_out: 0,
        },
        END,
      ],
      {},
      {
        options: {
          stage: {
            style: 'studio',
            backdrop: 'mist',
            padding: 36,
            captions: null,
            badges: null,
            badgesPosition: 'bottom-center',
            badgesSize: 'large',
            badgesRadius: 6,
            callouts: null,
            calloutPosition: 'lower-center',
            calloutSurface: 'glass',
            calloutSize: 'large',
            calloutRadius: 0,
            calloutFade: 0.35,
            chapters: null,
            title: null,
            cursorIdleSeconds: null,
          },
        },
      },
    );
    assert.equal(stage.studio?.badgesPosition, 'bottom-center');
    assert.equal(stage.studio.badgesSize, 'large');
    assert.equal(stage.studio.badgesRadius, 6);
    assert.equal(stage.callouts?.length, 5);
    assert.deepEqual(
      stage.callouts.map((c) => [c.title, c.t0, c.t1, c.surface, c.size, c.radius ?? 0, c.fadeOut]),
      [
        ['Step scoped', 0.5, 2.0, 'glass', 'large', 0, 0.35],
        ['Timed', 2.5, 4.0, 'scrim', 'xlarge', 8, 0.35],
        ['Persistent', 5.0, 7.4, 'glass', 'large', 0, 0.4],
        ['First', 8.0, 9.0, 'glass', 'large', 0, 0.35],
        ['Replacement', 9.0, 10.0, 'backdrop', 'large', 0, 0],
      ],
    );
    // A track without callouts omits `callouts` so classic StageData stays unchanged.
    assert.equal('callouts' in compose([END], {}), false);
  });

  it('clicks are the mousedowns; the pointer path excludes wheel events', () => {
    const stage = compose(
      [
        { t: 1, kind: 'input', type: 'mousemove', x: 1, y: 2, cursor: 'pointer' },
        { t: 2, kind: 'input', type: 'mousedown', x: 3, y: 4 },
        { t: 3, kind: 'input', type: 'wheel', x: 9, y: 9 },
        { t: 4, kind: 'input', type: 'keydown' },
        END,
      ],
      {},
    );
    assert.deepEqual(stage.clicks, [{ t: 2, x: 3, y: 4 }]);
    assert.deepEqual(
      stage.pointer.map((p) => [p.x, p.y, p.cursor]),
      [
        [1, 2, 'pointer'],
        [3, 4, 'default'],
      ],
    );
  });

  it("a caption stays to its step's end, at least the minimum, never past the next caption", () => {
    const stage = compose(
      [
        { t: 1, kind: 'caption', step: 0, text: 'one' },
        { t: 1.5, kind: 'step', phase: 'end', step: 0 },
        { t: 2, kind: 'caption', step: 1, text: 'two' },
        { t: 9, kind: 'step', phase: 'end', step: 1 },
        END,
      ],
      {},
    );
    const [one, two] = stage.captions;
    // The first would last min_seconds (2.5 by default) but the next caption begins at 2.
    assert.equal(one?.t0, 1);
    assert.equal(one.t1, 2);
    // The last runs to its step's end.
    assert.equal(two?.t1, 9);
  });

  it("a caption honours the take's minimum seconds, and a render's over it", () => {
    const records = [
      { t: 1, kind: 'caption', step: 0, text: 'c' },
      { t: 1.1, kind: 'step', phase: 'end', step: 0 },
      END,
    ];
    const take = { ...TAKE, captions: { min_seconds: 4 } };
    assert.equal(compose(records, {}, { take }).captions[0]?.t1, 5);
    assert.equal(compose(records, {}, { take, options: { captionSeconds: 2 } }).captions[0]?.t1, 3);
  });

  it('chapters carry through, and a zoom out ends the zoom before it', () => {
    const rect = { x: 1, y: 1, w: 10, h: 10 };
    const stage = compose(
      [
        { t: 0.5, kind: 'chapter', title: 'Files' },
        { t: 2, kind: 'zoom', rect, scale: 1.5 },
        { t: 4, kind: 'zoom', out: true },
        END,
      ],
      {},
    );
    assert.deepEqual(stage.chapters, [{ t: 0.5, title: 'Files' }]);
    assert.equal(stage.zooms.length, 1);
    assert.equal(stage.zooms[0]?.t0, 2);
    assert.equal(stage.zooms[0].t1, 4);
    assert.equal(stage.zooms[0].scale, 1.5);
  });

  it('restyles the overlays, the caption fade, and the zoom ramp', () => {
    const plain = compose([END], {});
    assert.equal(plain.overlays, true);
    const styled = compose(
      [END],
      {},
      { options: { overlays: false, captionFade: 0.5, zoomRamp: 1 } },
    );
    assert.equal(styled.overlays, false);
    assert.equal(styled.look.caption.fade, 0.5);
    assert.equal(styled.look.zoom.ramp, 1);
    assert.deepEqual(styled.look.margin, plain.look.margin, 'the rest of the look is the constant');
  });

  it('matches key badges across WebKit 1ms timeStamp quantization via step ownership or clock slack', () => {
    const stage = compose(
      [
        // Legacy track without `input.step`: keydown lands 0.3 ms before `step.t`.
        { t: 1.0005, kind: 'input', type: 'keydown', key: 't' },
        { t: 1.0008, kind: 'step', step: 0, phase: 'begin', verb: 'key', argument: 'T' },
        { t: 1.0025, kind: 'input', type: 'keyup', key: 't' },
        { t: 1.5, kind: 'step', step: 0, phase: 'end' },
        // Track with explicit `input.step`: held Shift lands 0.3 ms before `step.t`.
        { t: 2.0005, kind: 'input', step: 1, type: 'keydown', key: 'Shift' },
        {
          t: 2.0008,
          kind: 'step',
          step: 1,
          phase: 'begin',
          verb: 'key',
          argument: 'Shift',
          held_seconds: 1.5,
        },
        { t: 3.5005, kind: 'input', step: 1, type: 'keyup', key: 'Shift' },
        { t: 4.0, kind: 'step', step: 1, phase: 'end' },
        END,
      ],
      {},
    );
    assert.deepEqual(stage.keys, [
      { t: 1.0005, label: 'T' },
      { t: 2.0005, until: 3.5005, label: 'Shift' },
    ]);
  });

  it('forwards callout images, title-bar marks, height overrides, and stage accent into StageData', () => {
    const stage = compose(
      [
        { t: 0.1, kind: 'title_bar', top: 32, file: 'bar-1.png' },
        {
          t: 0,
          kind: 'callout',
          step: 0,
          wordmark: 'SampleApp',
          title: 'Hello',
          image: 'asset-abcdef012345.png',
          image_height: 92,
        },
        END,
      ],
      { 'bar-1.png': BYTES.bar },
      {
        take: { ...TAKE, title_bar_mark: { file: 'asset-1234567890ab.svg', height: 13 } },
        options: {
          stage: {
            style: 'studio',
            backdrop: 'mist',
            padding: 36,
            captions: false,
            badges: true,
            accent: '#6366F1',
            titleBarMarkHeight: 18,
            chapters: false,
            title: false,
            cursorIdleSeconds: null,
          },
        },
      },
    );
    assert.deepEqual(stage.windowFrame?.mark, {
      file: join('frames', 'asset-1234567890ab.svg'),
      height: 18,
    });
    assert.equal(stage.studio?.accent, '#6366F1');
    const first = stage.callouts?.[0];
    assert.ok(first !== undefined);
    assert.equal(first.wordmark, 'SampleApp');
    assert.equal(first.image, join('frames', 'asset-abcdef012345.png'));
    assert.equal(first.imageHeight, 92);
    // Without a stage override, the take's recorded title-bar mark height is preserved.
    const defaultHeight = compose(
      [{ t: 0.1, kind: 'title_bar', top: 32, file: 'bar-1.png' }, END],
      { 'bar-1.png': BYTES.bar },
      { take: { ...TAKE, title_bar_mark: { file: 'asset-1234567890ab.svg', height: 13 } } },
    );
    assert.equal(defaultHeight.windowFrame?.mark?.height, 13);
  });
});

describe('composeStage windowFrame', () => {
  it('is absent when the track has no title_bar record', () => {
    assert.equal('windowFrame' in compose([END], {}), false);
  });

  it("carries the bar's height and stills, the first shown from the start", () => {
    const stage = compose(
      [
        { t: 0.4, kind: 'title_bar', top: 28, file: 'bar-1.png' },
        { t: 3, kind: 'title_bar', top: 28, file: 'bar-2.png' },
        END,
      ],
      { 'bar-1.png': BYTES.bar, 'bar-2.png': BYTES.a },
    );
    assert.equal(stage.windowFrame?.top, 28);
    assert.deepEqual(
      stage.windowFrame.bars.map((bar) => bar.t),
      [0, 3],
    );
    assert.equal(stage.windowFrame.bars[0]?.file, join('frames', 'bar-1.png'));
  });
});

describe('parsePpm', () => {
  it('reads an 8-bit binary PPM, and nothing else', () => {
    const pixels = Buffer.from([1, 2, 3, 4, 5, 6]);
    const ppm = Buffer.concat([Buffer.from('P6\n2 1\n255\n'), pixels]);
    assert.deepEqual(parsePpm(ppm), { width: 2, height: 1, pixels });
    assert.equal(parsePpm(ppm.subarray(0, ppm.length - 1)), null, 'a short one');
    assert.equal(parsePpm(Buffer.from('P5\n2 1\n255\n\x01\x02')), null, 'a gray one');
    assert.equal(parsePpm(Buffer.from('')), null);
  });
});

const ffmpeg = whichProgram('ffmpeg');

describe.skipIf(ffmpeg === undefined)('composeStage under a zoom (ffmpeg)', () => {
  /** A one-colour PNG of `width` x `height` device pixels. */
  const png = (color: string, width: number, height: number): Buffer => {
    const file = join(mkdtempSync(join(root, 'png-')), 'frame.png');
    execFileSync(ffmpeg!, [
      ...[
        '-v',
        'error',
        '-f',
        'lavfi',
        '-i',
        `color=${color}:s=${String(width)}x${String(height)}`,
      ],
      ...['-frames:v', '1', file],
    ]);
    return readFileSync(file);
  };
  const zoomed = [
    { t: 0, kind: 'frame', file: 'a.png' },
    { t: 0.5, kind: 'zoom', rect: { x: 10, y: 10, w: 50, h: 50 }, scale: 2 },
    { t: 1, kind: 'frame', file: 'b.png' },
    END,
  ];

  it('decodes frames at the size their camera wrote, a window and scale that round', () => {
    // 201 x 1.5 is 301.5: the engine wrote 302 device pixels.
    const take = { ...TAKE, window: { width: 201, height: 101, scale: 1.5 } };
    const stage = compose(
      zoomed,
      { 'a.png': png('white', 302, 152), 'b.png': png('black', 302, 152) },
      { take },
    );
    assert.deepEqual(stage.frames[1]?.damage, { x: 0, y: 0, w: 302 / 1.5, h: 152 / 1.5 });
  });

  it('says why a frame does not decode, and when two frames differ in size', () => {
    assert.throws(
      () => compose(zoomed, { 'a.png': png('white', 20, 20), 'b.png': Buffer.from('not a png') }),
      /ffmpeg could not decode .*b\.png: \S/,
    );
    assert.throws(
      () => compose(zoomed, { 'a.png': png('white', 20, 20), 'b.png': png('black', 22, 20) }),
      /frames\/a\.png and frames\/b\.png differ in size \(20x20 and 22x20\)/,
    );
  });
});

describe('damageBetween', () => {
  // Two 4x2 RGB frames; one pixel differs.
  const same = Buffer.alloc(4 * 2 * 3);

  it('is null for identical frames', () => {
    assert.equal(damageBetween(same, Buffer.from(same), 4, 2, 1), null);
  });

  it('bounds the changed pixels, in CSS pixels', () => {
    const after = Buffer.from(same);
    after[(1 * 4 + 2) * 3] = 255; // row 1, column 2
    assert.deepEqual(damageBetween(same, after, 4, 2, 1), { x: 2, y: 1, w: 1, h: 1 });
    assert.deepEqual(damageBetween(same, after, 4, 2, 2), { x: 1, y: 0.5, w: 0.5, h: 0.5 });
  });
});
