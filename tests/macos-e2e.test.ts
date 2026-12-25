/**
 * The macOS host for real: build it from a read-only copy of its sources into an empty
 * cache, load a static page, send it input through the transport the shared driver uses,
 * and check the page saw trusted events and both cameras filmed frames; then make the
 * Chrome example on the macos backend, where every check must pass. Opt-in, since it needs
 * macOS, Swift, Chrome, and ffmpeg: `npm run e2e:macos` sets VIDTK_MACOS=1.
 *
 * VIDTK_MACOS_WINDOW_CAMERA=0 skips the window camera alone, for a machine where
 * ScreenCaptureKit cannot film. The full make test then uses the snapshot camera.
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it, vi } from 'vitest';
import {
  BUILD_BOUND_MS,
  buildHost,
  HOST_SOURCES,
  hostSourceFiles,
} from '../src/backends/macos/build.js';
import { macosBackend } from '../src/backends/macos/backend.js';
import { snapshotCamera } from '../src/backends/macos/camera-snapshot.js';
import { windowCamera } from '../src/backends/macos/camera-window.js';
import { connectHost, type HostSession } from '../src/backends/macos/host.js';
import type { Camera, Capture, ClockOwner } from '../src/backends/camera.js';
import type { KeyEventParams } from '../src/backends/transport.js';
import type { GuiTakeReceipt } from '../src/gui/take.js';
import type { GuiVerifyResult } from '../src/verify/gui.js';

const enabled = process.platform === 'darwin' && process.env.VIDTK_MACOS === '1';
const windowCameraEnabled = process.env.VIDTK_MACOS_WINDOW_CAMERA !== '0';

/**
 * The take's scale is 1.5, which no display draws at, so both cameras resample every frame
 * they keep, on a 1× runner and a 2× Mac alike.
 */
const WINDOW = { width: 640, height: 400, scale: 1.5, theme: 'light' } as const;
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
      seen.push({ type, trusted: event.isTrusted, key: event.key, meta: event.metaKey, stamp: event.timeStamp });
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
  /** The event's `timeStamp`, milliseconds since the document started. */
  stamp: number;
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
  // A command returns once WebKit has the event, not once the page has handled it, so a
  // key sent right after a click reached the page before the click's focus once, at a load
  // average of 50 (the page saw the keydown and the input missed its letter). The driver
  // waits after every action; this waits for the click's focus before typing.
  for (let waited = 0; waited < 2000; waited += 20) {
    if ((await session.evaluate<string>('document.activeElement?.id ?? ""')) === 'box') {
      break;
    }
    await pause(20);
  }
  const keys = [
    ...stroke('H', 'KeyH', SHIFT, 'H'),
    ...stroke('i', 'KeyI', 0, 'i'),
    ...stroke('!', 'Digit1', SHIFT, '!'),
    ...stroke('ArrowLeft', 'ArrowLeft', 0, null),
    ...stroke('k', 'KeyK', COMMAND, null),
    {
      type: 'rawKeyDown' as const,
      key: 'Shift',
      code: 'ShiftLeft',
      windowsVirtualKeyCode: 16,
      modifiers: SHIFT,
    },
    {
      type: 'keyUp' as const,
      key: 'Shift',
      code: 'ShiftLeft',
      windowsVirtualKeyCode: 16,
      modifiers: 0,
    },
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

/** An encoded frame's size in pixels, from its PNG header or its JPEG start-of-frame. */
function pictureSize(file: string): { width: number; height: number } {
  const data = readFileSync(file);
  if (data.readUInt32BE(0) === 0x89504e47) {
    return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
  }
  for (let at = 2; at + 9 < data.length; at += 2 + data.readUInt16BE(at + 2)) {
    const marker = data.readUInt16BE(at);
    if (marker >= 0xffc0 && marker <= 0xffc2) {
      return { width: data.readUInt16BE(at + 7), height: data.readUInt16BE(at + 5) };
    }
  }
  throw new Error(`${file}: no picture size`);
}

/**
 * Every frame the capture names is on disk, in time order, at the window's size at the
 * take's scale, whatever scale the display drew it at.
 */
function checkFrames(capture: Capture, dir: string, session: HostSession, least: number): void {
  assert.ok(
    capture.frames.length >= least,
    `${capture.frames.length} frames, at least ${least} expected`,
  );
  assert.equal(capture.width, WINDOW.width * WINDOW.scale);
  assert.equal(capture.height, WINDOW.height * WINDOW.scale);
  assert.equal(capture.stats?.scale, WINDOW.scale);
  assert.equal(capture.stats.backing_scale, session.ready.backing_scale);
  for (const [i, frame] of capture.frames.entries()) {
    assert.ok(statSync(join(dir, frame.file)).size > 0, `${frame.file} is written`);
    assert.equal(frame.bytes, statSync(join(dir, frame.file)).size);
    assert.deepEqual(pictureSize(join(dir, frame.file)), {
      width: capture.width,
      height: capture.height,
    });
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
  if (camera.name.startsWith('window-')) {
    // The compositor can coalesce the changes made by several input events. Hold each
    // new colour until ScreenCaptureKit has written another distinct frame.
    const written = () => readdirSync(dir).filter((name) => /^\d+\.jpg$/.test(name)).length;
    for (const color of ['red', 'green', 'blue', 'yellow', 'purple']) {
      const beforeChange = written();
      await session.evaluate(
        `document.getElementById('status').style.cssText = 'position:fixed; inset:0; background:${color}'`,
      );
      await vi.waitFor(
        () => {
          assert.ok(written() > beforeChange, `no frame for ${color}`);
        },
        {
          timeout: 5_000,
        },
      );
    }
  }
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

/**
 * The audit every macOS take ends with: no process of the host's session, nor this one,
 * asked macOS for a privacy permission without a preflight while it ran.
 */
async function noPrivacyRequests(session: HostSession, startMs: number): Promise<void> {
  const audit = await macosBackend.audit?.(session, { start_ms: startMs, end_ms: Date.now() });
  assert.deepEqual(audit?.failures, []);
  process.stderr.write(`privacy: ${JSON.stringify(audit.record)}\n`);
}

describe.skipIf(!enabled)('the macOS host (VIDTK_MACOS=1)', () => {
  const root = mkdtempSync(join(tmpdir(), 'vidtk-macos-'));
  const sources = join(root, 'macos-host');
  let binary = '';
  const server = createServer((_request, response) => {
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(PAGE);
  });
  let base = '';

  beforeAll(
    async () => {
      binary = await buildHost();
      await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      assert.ok(address !== null && typeof address === 'object');
      base = `http://127.0.0.1:${address.port}/`;
    },
    BUILD_BOUND_MS * 2 + 30_000,
  );

  it(
    'keeps the recording content fixed and detects a view resized behind the window',
    { timeout: 120_000 },
    () => {
      const probe = join(root, 'viewport-test');
      const built = spawnSync(
        'swiftc',
        [
          '-swift-version',
          '6',
          '-parse-as-library',
          join(HOST_SOURCES, 'Sources', 'vidtk-macos-host', 'HostWindow.swift'),
          join(import.meta.dirname, 'fixtures', 'native-viewport.swift'),
          '-o',
          probe,
        ],
        { encoding: 'utf8', timeout: 100_000 },
      );
      assert.equal(built.status, 0, built.error?.message ?? built.stderr);
      const checked = spawnSync(probe, { encoding: 'utf8', timeout: 10_000 });
      assert.equal(checked.status, 0, checked.error?.message ?? checked.stderr);
    },
  );

  it('bounds queued native frames and reports the first failed write', { timeout: 120_000 }, () => {
    const writer = join(HOST_SOURCES, 'Sources', 'vidtk-macos-host');
    const probe = join(root, 'frame-writer-test');
    const built = spawnSync(
      'swiftc',
      [
        '-swift-version',
        '6',
        '-parse-as-library',
        join(writer, 'Output.swift'),
        join(writer, 'FrameWriter.swift'),
        join(import.meta.dirname, 'fixtures', 'native-frame-writer.swift'),
        '-o',
        probe,
      ],
      { encoding: 'utf8', timeout: 100_000 },
    );
    assert.equal(built.status, 0, built.error?.message ?? built.stderr);
    const checked = spawnSync(probe, [root], { encoding: 'utf8', timeout: 10_000 });
    assert.equal(checked.status, 0, checked.error?.message ?? checked.stderr);
  });

  it(
    'builds the packaged host from read-only sources into an empty cache',
    { timeout: BUILD_BOUND_MS * 2 + 30_000 },
    async () => {
      // A read-only copy of the sources, built into an empty cache: a build that wrote into
      // the package would fail here.
      spawnSync('cp', ['-R', HOST_SOURCES, sources]);
      spawnSync('chmod', ['-R', 'a-w', sources]);
      const listing = hostSourceFiles(sources);
      const env = { ...process.env, VIDTK_CACHE_DIR: join(root, 'cache') };
      const cachedBinary = await buildHost({ sources, env });
      assert.deepEqual(hostSourceFiles(sources), listing);
      assert.ok(cachedBinary.startsWith(join(root, 'cache', 'macos-host')));
      assert.ok(existsSync(join(cachedBinary, '..', 'build.json')));
      // A second start reuses the build.
      assert.equal(await buildHost({ sources, env }), cachedBinary);
    },
  );

  afterAll(() => {
    server.close();
    if (existsSync(sources)) {
      spawnSync('chmod', ['-R', 'u+w', sources]);
    }
    rmSync(root, { recursive: true, force: true });
  });

  /** A fresh host on the page, for one test. */
  async function preparePage(session: HostSession): Promise<void> {
    assert.equal(session.ready.engine.name, 'WKWebView');
    await session.send('Page.addScriptToEvaluateOnNewDocument', {
      source: 'window.__vidtkInstalled = true;',
    });
    await session.send('Page.navigate', { url: base });
    assert.equal(await session.evaluate('window.__vidtkInstalled'), true);
    assert.deepEqual(session.ready.content, { width: WINDOW.width, height: WINDOW.height });
    assert.deepEqual(await session.evaluate('[innerWidth, innerHeight]'), [
      WINDOW.width,
      WINDOW.height,
    ]);
  }

  /** What the page saw, after checking every event was trusted. */
  async function seenByPage(session: HostSession): Promise<Seen[]> {
    const seen = await session.evaluate<Seen[]>('window.seen');
    assert.deepEqual(
      seen.filter((event) => !event.trusted),
      [],
      'every event the page saw is trusted',
    );
    // Each event carries the time it was made: a wheel event once carried 0, the
    // document's start, so a scroll's latency read as seconds.
    for (const [i, event] of seen.entries()) {
      assert.ok(event.stamp > 0, `${event.type} has a time`);
      if (i > 0) {
        assert.ok(event.stamp >= seen[i - 1]!.stamp - 1, `${event.type} ${i} is in time order`);
      }
    }
    return seen;
  }

  it.skipIf(!windowCameraEnabled)(
    'drives the page with trusted events, filmed by the window camera with its frame',
    { timeout: 60_000 },
    async () => {
      const start = Date.now();
      const session = await connectHost(binary, { window: WINDOW });
      try {
        await preparePage(session);
        const dir = join(root, 'window');
        const capture = await film(
          session,
          windowCamera({ format: 'jpeg', quality: 90, fps: 60, frame: true }),
          dir,
        );
        checkFrames(capture, dir, session, 5);
        const bars = capture.windowFrame?.titleBars ?? [];
        assert.ok(bars.length >= 1, 'the title bar is drawn when filming starts');
        assert.deepEqual(
          pictureSize(join(dir, bars[0]!.file)),
          {
            width: capture.width,
            height: Math.round((capture.windowFrame?.top ?? 0) * WINDOW.scale),
          },
          "the title bar spans the window, at the take's scale",
        );
        assert.ok((capture.stats?.delivered ?? 0) >= capture.frames.length);

        const seen = await seenByPage(session);
        const count = (type: string) => seen.filter((event) => event.type === type).length;
        assert.ok(count('pointermove') > 0, 'the page saw pointer moves');
        assert.equal(count('mousedown'), 1);
        assert.equal(count('click'), 1);
        assert.ok(count('wheel') > 0, 'the page saw the wheel');
        assert.deepEqual(
          seen
            .filter((event) => event.type === 'keydown')
            .map((e) => e.key + (e.meta ? '+meta' : '')),
          ['H', 'i', '!', 'ArrowLeft', 'k+meta', 'Shift'],
        );
        assert.ok(
          seen.some((event) => event.type === 'keyup' && event.key === 'Shift'),
          'the page saw Shift keyup',
        );
        assert.equal(await session.evaluate('document.getElementById("box").value'), 'Hi!');
        assert.ok((await session.evaluate<number>('window.scrollY')) > 0, 'the wheel scrolled');
        const state = await session.state();
        assert.equal(state.first_responder, 'WKWebView');
      } finally {
        await session.close();
      }
      await noPrivacyRequests(session, start);
    },
  );

  it('films the page with the snapshot camera', { timeout: 60_000 }, async () => {
    const start = Date.now();
    const session = await connectHost(binary, { window: WINDOW });
    try {
      await preparePage(session);
      const dir = join(root, 'snapshot');
      const capture = await film(
        session,
        snapshotCamera({ format: 'png', quality: 90, fps: 30 }),
        dir,
      );
      checkFrames(capture, dir, session, 2);
      const seen = await seenByPage(session);
      assert.ok(seen.length > 0);
      const shot = await session.send('Page.captureScreenshot', { format: 'png' });
      assert.equal(Buffer.from(shot.data, 'base64').readUInt32BE(0), 0x89504e47);
    } finally {
      await session.close();
    }
    await noPrivacyRequests(session, start);
  });

  it('rejects a page exception with its message, and a stop with nothing filming', async () => {
    const session = await connectHost(binary, { window: WINDOW });
    try {
      await preparePage(session);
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

const CLI = join(import.meta.dirname, '..', 'dist', 'src', 'cli', 'main.js');
const TOUR = join(import.meta.dirname, '..', 'examples', 'chrome', 'tour.yaml');

describe.skipIf(!enabled)('vidtk make on the macos backend', () => {
  const out = mkdtempSync(join(tmpdir(), 'vidtk-macos-make-'));
  afterAll(() => {
    rmSync(out, { recursive: true, force: true });
  });

  it('makes the native example tour, and every check passes', { timeout: 900_000 }, () => {
    // The Chrome example, run on the macos backend with the window's title bar. Its
    // receipt records the scale the display drew at and the take's, and the privacy
    // check found no request of the take's.
    const made = spawnSync(
      process.execPath,
      [
        CLI,
        'make',
        TOUR,
        '--set',
        'video.backend=macos',
        '--set',
        windowCameraEnabled ? 'video.camera.frame=true' : 'video.camera.name=snapshot',
        '--out',
        out,
        '--still',
        '--json',
      ],
      { encoding: 'utf8', maxBuffer: 64 * 1024 ** 2 },
    );
    const status = `make exited with ${made.status ?? made.signal ?? made.error?.message ?? 'no status'}`;
    let result: { take?: GuiTakeReceipt; verify?: GuiVerifyResult } | null;
    try {
      result = JSON.parse(made.stdout) as typeof result;
    } catch {
      assert.fail(`${status}; no JSON result\n${made.stderr}\n${made.stdout.slice(-4000)}`);
    }
    const take = result?.take;
    assert.ok(
      take?.ok,
      `${status}; take failed: ${JSON.stringify(take?.failures)}\n${made.stderr}`,
    );
    const verify = result?.verify;
    assert.ok(
      verify && Array.isArray(verify.checks),
      `${status}; no verification checks\n${made.stderr}`,
    );
    const failed = verify.checks.filter((check) => !check.ok);
    assert.deepEqual(failed, [], JSON.stringify(failed, null, 2));
    assert.equal(verify.ok, true, 'the combined verification verdict');
    assert.equal(made.status, 0, `${status}\n${made.stderr}`);
    assert.equal(verify.checks.length, 10, 'nine checks and the still');
    assert.equal(take.backend, 'macos');
    assert.equal(
      take.camera.name,
      windowCameraEnabled ? 'window-frame-jpeg-q90' : 'snapshot-jpeg-q90',
    );
    assert.equal(take.camera.scale, take.window.scale);
    assert.ok(Number(take.camera.backing_scale) > 0);
    const privacy = take.engine?.privacy as { ours: unknown[] } | undefined;
    assert.deepEqual(privacy?.ours, [], 'the privacy check ran and found nothing');
    process.stderr.write(
      `make on macos: ${JSON.stringify({ camera: take.camera, frames: take.frames, duration: take.duration_seconds })}\n`,
    );
  });
});
