/**
 * The macOS backend's two cameras (src/backends/macos/camera-*.ts) and its build key
 * (build.ts), against a stand-in host session, so neither Swift nor macOS is needed. The
 * snapshot camera's cases are ported from gui-demo's `tests/camera-snapshot.test.mjs`.
 */

import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { macosBackend } from '../src/backends/macos/backend.js';
import {
  HOST_SOURCES,
  hostBuildDir,
  hostSourceDigest,
  hostSourceFiles,
} from '../src/backends/macos/build.js';
import { snapshotCamera } from '../src/backends/macos/camera-snapshot.js';
import { windowCamera } from '../src/backends/macos/camera-window.js';
import type { CaptureResult, FilmResult, HostSession } from '../src/backends/macos/host.js';
import type { CameraSpec, ClockOwner } from '../src/backends/camera.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-cameras-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const ENCODING = { format: 'jpeg', quality: 90, fps: 60 } as const;
const DRIVER = null as unknown as ClockOwner;

/** A frames directory holding one four-byte frame. */
function framesDir(): string {
  const dir = mkdtempSync(join(root, 'frames-'));
  writeFileSync(join(dir, '000000.jpg'), 'jpeg');
  return dir;
}

/** A host session that answers only the camera commands, with these results. */
function hostAnswering(answers: {
  filmed?: Partial<FilmResult>;
  captured?: Partial<CaptureResult>;
}) {
  const frame = { index: 0, wall_ms: 1000, file: '000000.jpg', width: 4, height: 2 };
  return {
    film: () => Promise.resolve(),
    stopFilm: (): Promise<FilmResult> =>
      Promise.resolve({
        frames: [{ ...frame, requested_ms: 990 }],
        snapshots: 1,
        errors: [],
        latency_ms: { min: 10, median: 10, max: 10 },
        error: null,
        ...answers.filmed,
      }),
    capture: () => Promise.resolve({ width: 4, height: 2, scale: 2, title_bar_points: 32 }),
    stopCapture: (): Promise<CaptureResult> =>
      Promise.resolve({
        frames: [frame],
        delivered: 5,
        repeats: 4,
        idle: 0,
        largest_gap_ms: 16.66,
        title_bars: [{ wall_ms: 999, file: 'title-000.png', width: 8, height: 64 }],
        errors: [],
        ...answers.captured,
      }),
  } as unknown as HostSession;
}

describe('the snapshot camera', () => {
  it('returns the frames the host filmed, with their sizes on disk', async () => {
    const camera = snapshotCamera(ENCODING);
    await camera.start(hostAnswering({}), framesDir(), DRIVER);
    const capture = await camera.stop();
    assert.equal(camera.name, 'snapshot-jpeg-q90');
    assert.equal(capture.frames.length, 1);
    assert.equal(capture.frames[0]!.bytes, 4);
    assert.equal(capture.windowFrame, undefined);
  });

  it('fails when a snapshot failed and the host stopped filming early', async () => {
    const camera = snapshotCamera(ENCODING);
    await camera.start(
      hostAnswering({ filmed: { error: 'a snapshot failed: the web view has no window' } }),
      framesDir(),
      DRIVER,
    );
    await assert.rejects(
      camera.stop(),
      /the snapshot camera stopped early: a snapshot failed: the web view has no window/,
    );
  });
});

describe('the window camera', () => {
  it('returns the title bars only when it films the window frame', async () => {
    const framed = windowCamera({ ...ENCODING, frame: true });
    await framed.start(hostAnswering({}), framesDir(), DRIVER);
    const withFrame = await framed.stop();
    assert.equal(framed.name, 'window-frame-jpeg-q90');
    assert.deepEqual(withFrame.windowFrame, {
      top: 32,
      titleBars: [{ wall_ms: 999, file: 'title-000.png' }],
    });
    assert.equal(withFrame.stats?.repeats_dropped, 4);

    const bare = windowCamera({ ...ENCODING, format: 'png', frame: false });
    await bare.start(hostAnswering({}), framesDir(), DRIVER);
    assert.equal(bare.name, 'window-png');
    assert.equal((await bare.stop()).windowFrame, undefined);
  });

  it('fails when the host could not write a frame or a title bar', async () => {
    const lost = windowCamera({ ...ENCODING, frame: false });
    await lost.start(
      hostAnswering({ captured: { errors: ['cannot write x'] } }),
      framesDir(),
      DRIVER,
    );
    await assert.rejects(lost.stop(), /the window camera could not write: cannot write x/);

    const bar = windowCamera({ ...ENCODING, frame: true });
    await bar.start(
      hostAnswering({ captured: { title_bars: [{ error: 'the title bar did not draw' }] } }),
      framesDir(),
      DRIVER,
    );
    await assert.rejects(bar.stop(), /could not write a title bar: the title bar did not draw/);
  });
});

describe('the macos backend', () => {
  const spec = (name: CameraSpec['name']): CameraSpec => ({
    name,
    ...ENCODING,
    frame: true,
    main_thread_animations: false,
  });

  it('films with the window camera unless asked otherwise', () => {
    assert.equal(macosBackend.camera(spec('auto'))?.name, 'window-frame-jpeg-q90');
    assert.equal(macosBackend.camera(spec('snapshot'))?.name, 'snapshot-jpeg-q90');
    assert.equal(macosBackend.camera(spec('none')), null);
  });

  it("refuses Chrome's cameras, naming its own", () => {
    assert.throws(() => macosBackend.camera(spec('screencast')), /choose window .* or snapshot/);
  });
});

describe('the host build key', () => {
  it('covers the package sources and nothing a build leaves behind', () => {
    const files = hostSourceFiles();
    assert.ok(files.includes('Package.swift'));
    assert.ok(files.some((file) => file.startsWith('Sources/') && file.endsWith('.swift')));

    const copy = join(root, 'sources');
    cpSync(HOST_SOURCES, copy, { recursive: true });
    const digest = hostSourceDigest(copy);
    mkdirSync(join(copy, '.build'));
    writeFileSync(join(copy, '.build', 'output.o'), 'object');
    assert.equal(hostSourceDigest(copy), digest);

    writeFileSync(join(copy, 'Sources', 'extra.swift'), '// changed\n');
    assert.notEqual(hostSourceDigest(copy), digest);
  });

  it('keys a build by version and source digest, in the cache', () => {
    const dir = hostBuildDir('ab'.repeat(32), { VIDTK_CACHE_DIR: '/cache' });
    assert.match(dir, /^\/cache\/macos-host\/\d+\.\d+\.\d+[^/]*-abababababababab$/);
  });
});
