/**
 * Off-camera browser warmup (`warmup:` in GUI scenarios, src/gui/take.ts): runs real
 * interactions in the live browser session before `camera.start()`, optionally reloads
 * `url` into a fresh document, resets seeded input for the filmed take, leaves warmup out
 * of `track.jsonl`, and stamps `step` ownership on filmed `input` and `sent` records.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import type { Camera, GuiBackend } from '../src/backends/camera.js';
import type { Session, TransportCalls, TransportMethod } from '../src/backends/transport.js';
import { ofKind, readTrack } from '../src/core/track.js';
import { guiTake } from '../src/gui/take.js';
import { loadAnyScenario } from '../src/scenario/load.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-gui-warmup-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

interface RecordedSession {
  session: Session;
  events: string[];
}

/** A stand-in browser session that logs navigations, inputs, waits, and camera start order. */
function makeSession(options: { failWarmupWait?: string } = {}): RecordedSession {
  const events: string[] = [];
  let stale = false;
  let now = 1_000_000;
  let seenInputs: { type: string; t: number; seen: number; trusted: boolean; key?: string }[] = [];

  const session: Session = {
    window: { width: 800, height: 500, scale: 1, theme: 'light' },
    version: 'stand-in',
    send<M extends TransportMethod>(
      method: M,
      params: TransportCalls[M]['params'],
    ): Promise<TransportCalls[M]['result']> {
      now += 10;
      if (method === 'Page.navigate') {
        const url = (params as { url: string }).url;
        events.push(`navigate:${url}`);
        stale = false;
        seenInputs = [];
      } else if (method === 'Input.dispatchKeyEvent') {
        const p = params as { type: string; key: string };
        events.push(`key:${p.type}:${p.key}`);
        seenInputs.push({
          type: p.type === 'keyUp' ? 'keyup' : 'keydown',
          t: now - 0.5, // simulate WebKit 1ms quantization landing slightly before Node clock
          seen: now,
          trusted: true,
          key: p.key,
        });
      } else if (method === 'Input.dispatchMouseEvent') {
        const p = params as { type: string; x: number; y: number };
        if (p.type !== 'mouseMoved') {
          events.push(`mouse:${p.type}:${String(p.x)},${String(p.y)}`);
          seenInputs.push({
            type: p.type === 'mousePressed' ? 'mousedown' : 'mouseup',
            t: now,
            seen: now,
            trusted: true,
          });
        }
      }
      return Promise.resolve(
        (method === 'Page.captureScreenshot' ? { data: '' } : {}) as TransportCalls[M]['result'],
      );
    },
    evaluate<T>(expression: string): Promise<T> {
      now += 5;
      if (expression === 'window.__vidtk_stale = true') {
        stale = true;
        return Promise.resolve(true as T);
      }
      if (expression === 'window.__vidtk_stale !== true') {
        return Promise.resolve(!stale as T);
      }
      if (expression.startsWith("typeof window.__vidtk === 'object'")) {
        return Promise.resolve((expression.includes('__vidtk_stale') ? !stale : true) as T);
      }
      const call = expression.replace('window.__vidtk.', '');
      if (call === 'epoch()') {
        return Promise.resolve(now as T);
      }
      if (call === 'wallAhead()') {
        return Promise.resolve(0 as T);
      }
      if (call === 'mark()') {
        return Promise.resolve(seenInputs.length as T);
      }
      if (call.startsWith('locate(')) {
        return Promise.resolve({
          found: true,
          rect: { x: 10, y: 20, w: 80, h: 30 },
          point: { x: 50, y: 35 },
          hit: true,
          scrolled: false,
          cursor: 'pointer',
        } as T);
      }
      if (call.startsWith('wait(')) {
        const match = /^wait\("([^"]+)"/.exec(call);
        const waitName = match?.[1] ?? '';
        if (options.failWarmupWait === waitName && !events.includes('camera:start')) {
          return Promise.resolve({
            ok: false,
            input: now,
            first_change: null,
            resolved: now + 100,
            frames: 1,
            failing: [`not present: #${waitName}`],
          } as T);
        }
        return Promise.resolve({
          ok: true,
          input: now - 5,
          first_change: now - 2,
          ready: now,
          resolved: now,
          frames: 4,
        } as T);
      }
      if (call === 'drain()') {
        const drained = {
          inputs: seenInputs,
          frames: [],
          regions: [],
          busy: [],
          fetches: [],
        };
        seenInputs = [];
        return Promise.resolve(drained as T);
      }
      if (call === 'visibleText()') {
        return Promise.resolve({ title: 'Demo', text: 'ok' } as T);
      }
      throw new Error(`unexpected evaluate: ${expression}`);
    },
    close: () => Promise.resolve(),
  };

  return {
    session,
    events,
  };
}

let caseId = 0;
function writeScenario(yaml: string): string {
  const dir = mkdtempSync(join(root, `case-${String(caseId++)}-`));
  writeFileSync(
    join(dir, 'targets.yaml'),
    [
      'opened: [ready]',
      'targets: { tab: "#tab", doc: "#doc" }',
      'waits:',
      '  ready: { present: ["#app"] }',
      '  tab.ready: { present: ["#tab-panel"] }',
      '  doc.ready: { present: ["#doc-panel"] }',
      '',
    ].join('\n'),
  );
  const file = join(dir, 'demo.vidtk.yaml');
  writeFileSync(file, yaml);
  return file;
}

function fakeBackend(recorded: RecordedSession): GuiBackend {
  return {
    name: 'chrome',
    open: () => Promise.resolve(recorded.session),
    camera: (): Camera => ({
      name: 'screencast',
      backend: 'chrome',
      realTime: true,
      start: () => {
        recorded.events.push('camera:start');
        return Promise.resolve();
      },
      stop: () => {
        recorded.events.push('camera:stop');
        return Promise.resolve({
          frames: [
            {
              index: 0,
              wall_ms: 1_000_000,
              received_ms: 1_000_000,
              file: '000000.png',
              width: 800,
              height: 500,
              bytes: 0,
            },
          ],
          clock: 'page',
          width: 800,
          height: 500,
          stats: {},
        });
      },
    }),
  };
}

describe('GUI off-camera warmup', () => {
  it('walks scenario steps before camera.start, reloads url, and keeps warmup out of track.jsonl', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Warmed demo
url: http://127.0.0.1:1/
video: { backend: chrome, camera: { name: none } }
targets: targets.yaml
lead_in: 0
hold: 0
tail: 0
warmup: true
steps:
  - callout: Intro card
    hold: 0
  - click: tab
    wait: tab.ready
  - key: T
    wait: doc.ready
`);
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    const recorded = makeSession();
    const out = join(root, 'warmup-scenario.take');
    const receipt = await guiTake(loaded.scenario, {
      out,
      backend: { ...fakeBackend(recorded), camera: () => null },
    });
    assert.equal(receipt.ok, true, receipt.failures.join('; '));
    assert.ok(receipt.warmup !== undefined);
    assert.equal(receipt.warmup.steps, 2, 'callout-only step is skipped during scenario warmup');
    assert.equal(receipt.warmup.reload, true);
    // Initial open -> warmup click & key -> reload via about:blank -> fresh open -> filmed click & key.
    assert.deepEqual(
      recorded.events.filter((e) => e.startsWith('navigate:') || e.startsWith('key:keyDown:')),
      [
        'navigate:http://127.0.0.1:1/',
        'key:keyDown:t',
        'navigate:about:blank',
        'navigate:http://127.0.0.1:1/',
        'key:keyDown:t',
      ],
    );
    const records = readTrack(join(out, 'track.jsonl'));
    const inputs = ofKind(records, 'input');
    const keydowns = inputs.filter((i) => i.type === 'keydown');
    assert.equal(keydowns.length, 1, 'only the filmed keydown is in track.jsonl');
    assert.equal(keydowns[0]?.step, 2, 'filmed input carries its owning step index');
    const sent = ofKind(records, 'sent').filter((s) => s.type === 'keyDown');
    assert.equal(sent.length, 1);
    assert.equal(sent[0]?.step, 2);
  });

  it('runs explicit warmup steps with reload: false without navigating away', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Pre-positioned demo
url: http://127.0.0.1:1/
video: { backend: chrome, camera: { name: none } }
targets: targets.yaml
lead_in: 0
hold: 0
tail: 0
warmup:
  reload: false
  steps:
    - click: tab
      wait: tab.ready
steps:
  - key: T
    wait: doc.ready
`);
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    const recorded = makeSession();
    const out = join(root, 'warmup-no-reload.take');
    const receipt = await guiTake(loaded.scenario, {
      out,
      backend: { ...fakeBackend(recorded), camera: () => null },
    });
    assert.equal(receipt.ok, true, receipt.failures.join('; '));
    assert.ok(receipt.warmup !== undefined);
    assert.equal(receipt.warmup.steps, 1);
    assert.equal(receipt.warmup.reload, false);
    assert.deepEqual(
      recorded.events.filter((e) => e.startsWith('navigate:')),
      ['navigate:http://127.0.0.1:1/'],
    );
    const records = readTrack(join(out, 'track.jsonl'));
    assert.equal(
      ofKind(records, 'input').filter((i) => i.type === 'mousedown').length,
      0,
      'warmup click was drained before the track began',
    );
    assert.equal(ofKind(records, 'input').filter((i) => i.type === 'keydown').length, 1);
  });

  it('fails cleanly before starting the camera when a warmup wait fails', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Broken warmup
url: http://127.0.0.1:1/
video: { backend: chrome }
targets: targets.yaml
lead_in: 0
hold: 0
tail: 0
warmup:
  - click: tab
    wait: tab.ready
steps:
  - key: T
    wait: doc.ready
`);
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    const recorded = makeSession({ failWarmupWait: 'tab.ready' });
    const out = join(root, 'warmup-fail.take');
    const receipt = await guiTake(loaded.scenario, {
      out,
      backend: fakeBackend(recorded),
    });
    assert.equal(receipt.ok, false);
    assert.match(receipt.failures.join('\n'), /warmup 1\/1 click tab: wait tab\.ready fell back/);
    assert.equal(
      recorded.events.includes('camera:start'),
      false,
      'camera never starts when warmup fails',
    );
  });

  it('skips warmup when GuiTakeOptions.warmup is false (--no-warmup)', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Skipped warmup
url: http://127.0.0.1:1/
video: { backend: chrome, camera: { name: none } }
targets: targets.yaml
lead_in: 0
hold: 0
tail: 0
warmup: true
steps:
  - key: T
    wait: doc.ready
`);
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    const recorded = makeSession();
    const out = join(root, 'warmup-skipped.take');
    const receipt = await guiTake(loaded.scenario, {
      out,
      backend: { ...fakeBackend(recorded), camera: () => null },
      warmup: false,
    });
    assert.equal(receipt.ok, true, receipt.failures.join('; '));
    assert.equal(receipt.warmup, undefined);
    assert.deepEqual(
      recorded.events.filter((e) => e.startsWith('navigate:') || e.startsWith('key:keyDown:')),
      ['navigate:http://127.0.0.1:1/', 'key:keyDown:t'],
    );
  });

  it('stages callout and title-bar image assets into frames/ and accepts retakes over them', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Branded demo
url: http://127.0.0.1:1/
video: { backend: chrome, camera: { name: none } }
stage:
  style: studio
  title_bar_mark: mark.svg
  title_bar_mark_height: 14
targets: targets.yaml
lead_in: 0
hold: 0
tail: 0
steps:
  - callout:
      image: logo.png
      image_height: 72
      wordmark: SampleApp
      title: Intro
    hold: 0
  - key: T
    wait: doc.ready
`);
    const dir = dirname(file);
    writeFileSync(join(dir, 'mark.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
    writeFileSync(join(dir, 'logo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    const out = join(root, 'branded-assets.take');
    const first = await guiTake(loaded.scenario, {
      out,
      backend: { ...fakeBackend(makeSession()), camera: () => null },
    });
    assert.equal(first.ok, true, first.failures.join('; '));
    const records = readTrack(join(out, 'track.jsonl'));
    const takeRecord = ofKind(records, 'take')[0];
    const calloutRecord = ofKind(records, 'callout')[0];
    assert.ok(takeRecord?.title_bar_mark !== undefined);
    assert.ok(takeRecord.title_bar_mark.file.startsWith('asset-'));
    assert.equal(takeRecord.title_bar_mark.height, 14);
    assert.ok(existsSync(join(out, 'frames', takeRecord.title_bar_mark.file)));
    assert.ok(calloutRecord?.image !== undefined);
    assert.ok(calloutRecord.image.startsWith('asset-'));
    assert.equal(calloutRecord.image_height, 72);
    assert.ok(existsSync(join(out, 'frames', calloutRecord.image)));

    // Retaking into the same take directory succeeds even with staged asset-* files in frames/.
    const second = await guiTake(loaded.scenario, {
      out,
      backend: { ...fakeBackend(makeSession()), camera: () => null },
    });
    assert.equal(second.ok, true, second.failures.join('; '));
  });

  it('refuses unsupported image extensions inside guiTake even when called directly', async () => {
    const file = writeScenario(`
format: vidtk/v1.0
title: Bad asset
url: http://127.0.0.1:1/
video: { backend: chrome, camera: { name: none } }
stage:
  title_bar_mark: bad.txt
targets: targets.yaml
steps:
  - hold: 0
`);
    writeFileSync(join(dirname(file), 'bad.txt'), 'not an image');
    const loaded = loadAnyScenario(file, {});
    assert.ok(loaded.backend !== 'terminal');
    await assert.rejects(
      guiTake(loaded.scenario, {
        out: join(root, 'bad-asset.take'),
        backend: { ...fakeBackend(makeSession()), camera: () => null },
      }),
      /unsupported image extension "\.txt"/,
    );
  });
});
