/**
 * The macOS backend's two cameras (src/backends/macos/camera-*.ts) and its build key
 * (build.ts), against a stand-in host session, so neither Swift nor macOS is needed. The
 * snapshot camera's cases are ported from gui-demo's `tests/camera-snapshot.test.mjs`.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { afterAll, describe, it, vi } from 'vitest';
import { macosBackend } from '../src/backends/macos/backend.js';
import {
  HOST_SOURCES,
  buildHost,
  hostBuildDir,
  hostSourceDigest,
  hostSourceFiles,
  swiftToolchain,
} from '../src/backends/macos/build.js';
import { snapshotCamera } from '../src/backends/macos/camera-snapshot.js';
import { windowCamera } from '../src/backends/macos/camera-window.js';
import type {
  CaptureResult,
  FilmOptions,
  FilmResult,
  HostSession,
} from '../src/backends/macos/host.js';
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

/**
 * A host session on a 1× display, for a take at 2×, that answers only the camera commands,
 * with these results, and keeps the options each camera command was sent.
 */
function hostAnswering(
  answers: {
    filmed?: Partial<FilmResult>;
    captured?: Partial<CaptureResult>;
  },
  sent: FilmOptions[] = [],
) {
  const frame = { index: 0, wall_ms: 1000, file: '000000.jpg', width: 4, height: 2 };
  return {
    window: { width: 2, height: 1, scale: 2, theme: 'light' },
    ready: { backing_scale: 1 },
    film: (options: FilmOptions) => {
      sent.push(options);
      return Promise.resolve();
    },
    stopFilm: (): Promise<FilmResult> =>
      Promise.resolve({
        frames: [{ ...frame, requested_ms: 990 }],
        snapshots: 1,
        errors: [],
        latency_ms: { min: 10, median: 10, max: 10 },
        error: null,
        ...answers.filmed,
      }),
    capture: (options: FilmOptions) => {
      sent.push(options);
      return Promise.resolve({
        width: 4,
        height: 2,
        scale: options.scale,
        backing_scale: 1,
        title_bar_points: 32,
      });
    },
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
    const sent: FilmOptions[] = [];
    await camera.start(hostAnswering({}, sent), framesDir(), DRIVER);
    const capture = await camera.stop();
    // Filmed on the 1× display, written at the take's 2×, and both on the receipt.
    assert.equal(sent[0]?.scale, 2);
    assert.equal(capture.stats?.scale, 2);
    assert.equal(capture.stats.backing_scale, 1);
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
    const sent: FilmOptions[] = [];
    await framed.start(hostAnswering({}, sent), framesDir(), DRIVER);
    const withFrame = await framed.stop();
    assert.equal(sent[0]?.scale, 2);
    assert.equal(withFrame.stats?.scale, 2);
    assert.equal(withFrame.stats.backing_scale, 1);
    assert.equal(framed.name, 'window-frame-jpeg-q90');
    assert.deepEqual(withFrame.windowFrame, {
      top: 32,
      titleBars: [{ wall_ms: 999, file: 'title-000.png' }],
    });
    assert.equal(withFrame.stats.repeats_dropped, 4);

    const bare = windowCamera({ ...ENCODING, format: 'png', frame: false });
    await bare.start(hostAnswering({}), framesDir(), DRIVER);
    assert.equal(bare.name, 'window-png');
    assert.equal((await bare.stop()).windowFrame, undefined);
  });

  it('gives the host an absolute frames directory when the take names a relative one', async () => {
    // `vidtk make` names `out/<name>.take/frames`; the host refuses a relative directory.
    const relativeDir = relative(process.cwd(), framesDir());
    for (const camera of [windowCamera({ ...ENCODING, frame: false }), snapshotCamera(ENCODING)]) {
      const sent: FilmOptions[] = [];
      await camera.start(hostAnswering({}, sent), relativeDir, DRIVER);
      assert.equal(sent[0]?.dir, resolve(relativeDir));
      assert.equal((await camera.stop()).frames[0]?.bytes, 4);
    }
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

describe('the native Swift toolchain', () => {
  it.skipIf(process.platform !== 'darwin').each(['SIGTERM', 'SIGINT'] as const)(
    'stops the Swift driver and compiler and cleans their staging before the CLI exits on %s',
    { timeout: 25_000 },
    async (signal) => {
      const bin = mkdtempSync(join(root, 'waiting-swift-'));
      const cache = mkdtempSync(join(root, 'interrupt-cache-'));
      const marker = join(bin, 'pids');
      writeFileSync(join(bin, 'xcode-select'), '#!/bin/sh\necho /\n', { mode: 0o755 });
      writeFileSync(
        join(bin, 'swift'),
        `#!/bin/sh
if [ "$1" = "--version" ]; then echo "Apple Swift version 6.0"; exit 0; fi
/bin/sleep 90 &
echo "$$ $!" > "$VIDTK_TEST_SWIFT_PIDS"
wait
`,
        { mode: 0o755 },
      );
      const file = join(bin, 'tour.yaml');
      writeFileSync(
        file,
        "url: http://127.0.0.1:1/\nvideo: { backend: macos }\ntargets: { targets: { go: '#go' } }\nsteps: [{ click: go }]\n",
      );
      const cli = join(import.meta.dirname, '..', 'dist', 'src', 'cli', 'bin.cjs');
      const child = spawn(process.execPath, [cli, 'take', file, '-o', join(bin, 'out.take')], {
        env: {
          ...process.env,
          PATH: `${bin}:${process.env.PATH ?? ''}`,
          VIDTK_CACHE_DIR: cache,
          VIDTK_TEST_SWIFT_PIDS: marker,
        },
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      let stderr = '';
      child.stderr.on('data', (chunk: Buffer) => {
        stderr += chunk.toString();
      });
      const stopped = once(child, 'exit');
      try {
        await vi.waitFor(
          () => {
            assert.ok(existsSync(marker), stderr);
          },
          { timeout: 15_000 },
        );
        const pids = readFileSync(marker, 'utf8').trim().split(' ').map(Number);
        child.kill(signal);
        assert.deepEqual(await stopped, [130, null], stderr);
        assert.deepEqual(readdirSync(join(cache, 'macos-host')), []);
        await vi.waitFor(() => {
          for (const pid of pids) {
            assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
          }
        });
      } finally {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill('SIGKILL');
        }
        if (existsSync(marker)) {
          const pid = Number(readFileSync(marker, 'utf8').split(' ')[0]);
          try {
            process.kill(-pid, 'SIGKILL');
          } catch {
            // The process group was already cleaned up.
          }
        }
        await stopped;
      }
    },
  );

  it.skipIf(process.platform !== 'darwin' || process.getuid?.() === 0)(
    'reports the compiler failure when its staging directory cannot be removed',
    async () => {
      const bin = mkdtempSync(join(root, 'failing-swift-'));
      const cache = mkdtempSync(join(root, 'build-cache-'));
      writeFileSync(join(bin, 'xcode-select'), '#!/bin/sh\necho /\n', { mode: 0o755 });
      // $5 is SwiftPM's --package-path. Leave its source files readable but not removable.
      writeFileSync(
        join(bin, 'swift'),
        `#!/bin/sh
if [ "$1" = "--version" ]; then echo "Apple Swift version 6.0"; exit 0; fi
/bin/chmod 0555 "$5"
echo "fixture compiler failure" >&2
exit 1
`,
        { mode: 0o755 },
      );
      const messages: string[] = [];
      vi.stubEnv('PATH', bin);
      try {
        await assert.rejects(
          buildHost({ env: { VIDTK_CACHE_DIR: cache }, onProgress: (line) => messages.push(line) }),
          /fixture compiler failure/,
        );
        assert.ok(messages.some((line) => line.includes('could not remove')));
      } finally {
        vi.unstubAllEnvs();
        const builds = join(cache, 'macos-host');
        for (const name of readdirSync(builds)) {
          chmodSync(join(builds, name, 'src'), 0o755);
        }
      }
    },
  );

  it('rejects an older compiler even when swift --version succeeds', () => {
    const bin = mkdtempSync(join(root, 'toolchain-'));
    writeFileSync(join(bin, 'xcode-select'), '#!/bin/sh\necho /\n', { mode: 0o755 });
    const swift = join(bin, 'swift');
    writeFileSync(swift, '#!/bin/sh\necho "Apple Swift version 5.10"\n', { mode: 0o755 });
    vi.stubEnv('PATH', bin);
    try {
      const older = swiftToolchain();
      assert.equal(older.ok, false);
      assert.match(older.detail, /needs Swift 6 or later/);
      writeFileSync(swift, '#!/bin/sh\necho "Apple Swift version 6.0"\n');
      assert.equal(swiftToolchain().ok, true);
    } finally {
      vi.unstubAllEnvs();
    }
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
