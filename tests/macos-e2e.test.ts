/**
 * The macOS host for real: build it from a read-only copy of its sources into an empty
 * cache, load a static page, send it input through the transport the shared driver uses,
 * and check the page saw trusted events and both cameras filmed frames. Opt-in, since it
 * needs macOS and Swift: `npm run e2e:macos` sets VIDTK_MACOS=1.
 *
 * VIDTK_MACOS_WINDOW_CAMERA=0 skips the window camera alone, for a machine where
 * ScreenCaptureKit cannot film; the CI workflow says why it sets it, where it does.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import {
  BUILD_BOUND_MS,
  buildHost,
  HOST_SOURCES,
  hostSourceFiles,
} from '../src/backends/macos/build.js';
import { snapshotCamera } from '../src/backends/macos/camera-snapshot.js';
import { windowCamera } from '../src/backends/macos/camera-window.js';
import { connectHost, type HostSession } from '../src/backends/macos/host.js';
import type { Camera, Capture, ClockOwner } from '../src/backends/camera.js';
import type { KeyEventParams } from '../src/backends/transport.js';

const enabled = process.platform === 'darwin' && process.env.VIDTK_MACOS === '1';
const windowCameraEnabled = process.env.VIDTK_MACOS_WINDOW_CAMERA !== '0';

const WINDOW = { width: 640, height: 400, scale: 2, theme: 'light' } as const;
const SHIFT = 8;
const COMMAND = 4;

/**
 * The page: every input event it sees, whether trusted, and a visible change on each, so
 * a camera has something to film.
 */
const PAGE = `<!doctype html>
<html><head><title>vidtk host check</title><style>
  body { margin: 0; font: 20px -apple-system, sans-serif; }
  #status { padding: 12px; }
  #target { margin: 12px; width: 200px; height: 80px; background: #ccd; }
  #target:hover { background: #3a6; }
  #box { margin: 12px; font-size: 20px; }
  #tall { height: 3000px; background: linear-gradient(#fff, #36c); }
</style></head><body>
<div id="status">ready</div><div id="target"></div><input id="box">
<div id="tall"></div>
<script>
  window.seen = [];
  for (const type of ['pointermove', 'mousedown', 'mouseup', 'click', 'keydown', 'keyup', 'wheel']) {
    addEventListener(type, (event) => {
      seen.push({ type, trusted: event.isTrusted, key: event.key, meta: event.metaKey });
      document.getElementById('status').textContent = type + ' ' + seen.length;
    }, true);
  }
</script></body></html>`;

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const DRIVER = null as unknown as ClockOwner;

interface Seen {
  type: string;
  trusted: boolean;
  key: string;
  meta: boolean;
}

/**
 * A key going down and up, as the driver sends it: `text` is what it types, or null for a
 * key that types nothing (a raw key down).
 */
function stroke(key: string, code: string, modifiers: number, text: string | null) {
  const down: KeyEventParams = {
    type: text === null ? 'rawKeyDown' : 'keyDown',
    key,
    code,
    windowsVirtualKeyCode: 0,
    modifiers,
    ...(text === null ? {} : { text }),
  };
  return [down, { type: 'keyUp', key, code, windowsVirtualKeyCode: 0, modifiers } as const];
}

/** Move over the target, click the input, type into it, press keys, and scroll. */
async function perform(session: HostSession): Promise<void> {
  for (let i = 0; i <= 20; i++) {
    await session.send('Input.dispatchMouseEvent', {
      type: 'mouseMoved',
      x: 20 + i * 8,
      y: 60 + i * 3,
      button: 'none',
      buttons: 0,
      clickCount: 0,
    });
    await pause(16);
  }
  const box = await session.evaluate<{ x: number; y: number }>(
    '(() => { const r = document.getElementById("box").getBoundingClientRect(); return { x: r.x + 20, y: r.y + r.height / 2 }; })()',
  );
  for (const type of ['mousePressed', 'mouseReleased'] as const) {
    await session.send('Input.dispatchMouseEvent', {
      type,
      ...box,
      button: 'left',
      buttons: type === 'mousePressed' ? 1 : 0,
      clickCount: 1,
    });
  }
  const keys = [
    ...stroke('H', 'KeyH', SHIFT, 'H'),
    ...stroke('i', 'KeyI', 0, 'i'),
    ...stroke('!', 'Digit1', SHIFT, '!'),
    ...stroke('ArrowLeft', 'ArrowLeft', 0, null),
    ...stroke('k', 'KeyK', COMMAND, null),
  ];
  for (const params of keys) {
    await session.send('Input.dispatchKeyEvent', params);
    await pause(30);
  }
  for (let i = 0; i < 8; i++) {
    await session.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x: 300,
      y: 300,
      deltaX: 0,
      deltaY: 60,
    });
    await pause(30);
  }
  await pause(400);
}

/** Every frame the capture names is on disk, in time order, at the window's pixel size. */
function checkFrames(capture: Capture, dir: string, session: HostSession, least: number): void {
  assert.ok(
    capture.frames.length >= least,
    `${capture.frames.length} frames, at least ${least} expected`,
  );
  assert.equal(capture.width, WINDOW.width * session.window.scale);
  assert.equal(capture.height, WINDOW.height * session.window.scale);
  for (const [i, frame] of capture.frames.entries()) {
    assert.ok(statSync(join(dir, frame.file)).size > 0, `${frame.file} is written`);
    assert.equal(frame.bytes, statSync(join(dir, frame.file)).size);
    if (i > 0) {
      assert.ok(frame.wall_ms >= capture.frames[i - 1]!.wall_ms, 'frames are in time order');
    }
  }
}

async function film(
  session: HostSession,
  camera: Camera<HostSession>,
  dir: string,
): Promise<Capture> {
  const before = Date.now();
  await camera.start(session, dir, DRIVER);
  await perform(session);
  const capture = await camera.stop();
  const after = Date.now();
  for (const frame of capture.frames) {
    assert.ok(
      frame.wall_ms >= before - 1000 && frame.wall_ms <= after,
      'frames are timed on the wall clock',
    );
  }
  process.stderr.write(
    `${camera.name}: ${capture.frames.length} frames ${JSON.stringify(capture.stats)}\n`,
  );
  return capture;
}

describe.skipIf(!enabled)('the macOS host (VIDTK_MACOS=1)', () => {
  const root = mkdtempSync(join(tmpdir(), 'vidtk-macos-'));
  const sources = join(root, 'macos-host');
  let binary = '';
  let server: Server;
  let base = '';
  let session: HostSession;

  beforeAll(
    async () => {
      // A read-only copy of the sources, built into an empty cache: a build that wrote into
      // the package would fail here.
      spawnSync('cp', ['-R', HOST_SOURCES, sources]);
      spawnSync('chmod', ['-R', 'a-w', sources]);
      const listing = hostSourceFiles(sources);
      const env = { ...process.env, VIDTK_CACHE_DIR: join(root, 'cache') };
      binary = await buildHost({ sources, env });
      assert.deepEqual(hostSourceFiles(sources), listing);
      assert.ok(binary.startsWith(join(root, 'cache', 'macos-host')));
      assert.ok(existsSync(join(binary, '..', 'build.json')));
      // A second start reuses the build.
      assert.equal(await buildHost({ sources, env }), binary);

      server = createServer((_request, response) => {
        response.setHeader('content-type', 'text/html; charset=utf-8');
        response.end(PAGE);
      });
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      assert.ok(address !== null && typeof address === 'object');
      base = `http://127.0.0.1:${address.port}/`;
    },
    BUILD_BOUND_MS * 2 + 30_000,
  );

  afterAll(() => {
    server.close();
    spawnSync('chmod', ['-R', 'u+w', sources]);
    rmSync(root, { recursive: true, force: true });
  });

  /** A fresh host on the page, for one test. */
  async function open(): Promise<HostSession> {
    session = await connectHost(binary, { window: WINDOW });
    assert.equal(session.ready.engine.name, 'WKWebView');
    await session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__vidtkInstalled = true;',
    });
    await session.send('Page.navigate', { url: base });
    assert.equal(await session.evaluate('window.__vidtkInstalled'), true);
    return session;
  }

  /** What the page saw, after checking every event was trusted. */
  async function seenByPage(): Promise<Seen[]> {
    const seen = await session.evaluate<Seen[]>('window.seen');
    assert.deepEqual(
      seen.filter((event) => !event.trusted),
      [],
      'every event the page saw is trusted',
    );
    return seen;
  }

  it.skipIf(!windowCameraEnabled)(
    'drives the page with trusted events, filmed by the window camera with its frame',
    { timeout: 60_000 },
    async () => {
      await open();
      try {
        const dir = join(root, 'window');
        const capture = await film(
          session,
          windowCamera({ format: 'jpeg', quality: 90, fps: 60, frame: true }),
          dir,
        );
        checkFrames(capture, dir, session, 5);
        const bars = capture.windowFrame?.titleBars ?? [];
        assert.ok(bars.length >= 1, 'the title bar is drawn when filming starts');
        const png = readFileSync(join(dir, bars[0]!.file));
        assert.equal(png.readUInt32BE(16), capture.width, 'the title bar spans the window');
        assert.ok((capture.stats?.delivered ?? 0) >= capture.frames.length);

        const seen = await seenByPage();
        const count = (type: string) => seen.filter((event) => event.type === type).length;
        assert.ok(count('pointermove') > 0, 'the page saw pointer moves');
        assert.equal(count('mousedown'), 1);
        assert.equal(count('click'), 1);
        assert.ok(count('wheel') > 0, 'the page saw the wheel');
        assert.deepEqual(
          seen
            .filter((event) => event.type === 'keydown')
            .map((e) => e.key + (e.meta ? '+meta' : '')),
          ['H', 'i', '!', 'ArrowLeft', 'k+meta'],
        );
        assert.equal(await session.evaluate('document.getElementById("box").value'), 'Hi!');
        assert.ok((await session.evaluate<number>('window.scrollY')) > 0, 'the wheel scrolled');
        const state = await session.state();
        assert.equal(state.first_responder, 'WKWebView');
      } finally {
        await session.close();
      }
    },
  );

  it('films the page with the snapshot camera', { timeout: 60_000 }, async () => {
    await open();
    try {
      const dir = join(root, 'snapshot');
      const capture = await film(
        session,
        snapshotCamera({ format: 'png', quality: 90, fps: 30 }),
        dir,
      );
      checkFrames(capture, dir, session, 2);
      const seen = await seenByPage();
      assert.ok(seen.length > 0);
      const shot = await session.send('Page.captureScreenshot', { format: 'png' });
      assert.equal(Buffer.from(shot.data, 'base64').readUInt32BE(0), 0x89504e47);
    } finally {
      await session.close();
    }
  });

  it('rejects a page exception with its message, and a stop with nothing filming', async () => {
    await open();
    try {
      await assert.rejects(
        session.evaluate('(() => { throw new Error("the page broke") })()'),
        /the page threw: .*the page broke/,
      );
      await assert.rejects(session.stopCapture(), /not capturing/);
      await assert.rejects(session.stopFilm(), /not filming/);
    } finally {
      await session.close();
    }
  });
});
