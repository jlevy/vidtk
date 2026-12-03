import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, it, vi } from 'vitest';
import type { ClockOwner } from '../src/backends/camera.js';
import { screencastCamera } from '../src/backends/chrome/camera-screencast.js';
import { steppedCamera } from '../src/backends/chrome/camera-stepped.js';
import { realTimeClock } from '../src/backends/chrome/driver.js';
import type { ChromeSession } from '../src/backends/chrome/session.js';
import * as fsutil from '../src/core/fsutil.js';

const frames = mkdtempSync(join(tmpdir(), 'vidtk-camera-'));
afterAll(() => {
  rmSync(frames, { recursive: true, force: true });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function cameraSession(call: ChromeSession['call']) {
  const listeners = new Map<string, (params: Record<string, unknown>) => void>();
  const session: ChromeSession = {
    window: { width: 1, height: 1, scale: 1, theme: 'light' },
    version: 'test',
    call,
    on(method, listener) {
      listeners.set(method, listener);
      return () => listeners.delete(method);
    },
    close: () => Promise.resolve(),
    send: () => Promise.reject(new Error('unexpected input')),
    evaluate: <T>() => Promise.resolve(0 as T),
  };
  const driver: ClockOwner = { clock: realTimeClock(0), helper: <T>() => Promise.resolve(0 as T) };
  return { session, listeners, driver };
}

function pendingScreencast() {
  const acknowledgements: number[] = [];
  const { session, listeners, driver } = cameraSession((method, params) => {
    if (method === 'Page.screencastFrameAck') {
      acknowledgements.push(Number(params?.sessionId));
    }
    return Promise.resolve({});
  });
  const writes: { path: string; resolve: () => void }[] = [];
  vi.spyOn(fsutil, 'writeFileAtomicAsync').mockImplementation(
    (path) => new Promise<void>((resolve) => writes.push({ path, resolve })),
  );
  const camera = screencastCamera({ format: 'png', quality: 100 });
  const png = Buffer.alloc(24);
  png.writeUInt32BE(0x89504e47);
  png.writeUInt32BE(1, 16);
  png.writeUInt32BE(1, 20);
  const send = (id: number): void => {
    listeners.get('Page.screencastFrame')!({
      data: png.toString('base64'),
      sessionId: id,
      metadata: { timestamp: id },
    });
  };
  return { session, driver, camera, send, writes, acknowledgements };
}

describe('screencast frame writes', () => {
  it('retains frame order and timestamps when writes complete out of order', async () => {
    const { session, driver, camera, send, writes, acknowledgements } = pendingScreencast();
    await camera.start(session, frames, driver);
    for (let id = 1; id <= 8; id++) {
      send(id);
    }
    writes[7]!.resolve();
    await new Promise<void>((resolve) => setImmediate(resolve));
    send(9);
    const stopped = camera.stop();
    for (const write of writes) {
      write.resolve();
    }
    const result = await stopped;
    assert.deepEqual(acknowledgements, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
    assert.deepEqual(
      result.frames.map(({ index, wall_ms, file }) => [index, wall_ms, join(frames, file)]),
      writes.map(({ path }, index) => [index, (index + 1) * 1000, path]),
    );
  });

  it('fails a take on a full write queue and waits for the admitted frames', async () => {
    const { session, driver, camera, send, writes, acknowledgements } = pendingScreencast();
    await camera.start(session, frames, driver);
    for (let id = 1; id <= 40; id++) {
      send(id);
    }
    assert.equal(writes.length, 8);
    assert.deepEqual(acknowledgements, [1, 2, 3, 4, 5, 6, 7, 8]);
    let drained = false;
    const stopped = assert.rejects(camera.stop(), /screencast frame writes exceeded/).then(() => {
      drained = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(drained, false);
    for (const write of writes) {
      write.resolve();
    }
    await stopped;
  });
});

describe('camera failure handling', () => {
  it('reports a frame write failure at stop even when it rejects during filming', async () => {
    const { session, listeners, driver } = cameraSession(() => Promise.resolve({}));
    const write = vi
      .spyOn(fsutil, 'writeFileAtomicAsync')
      .mockRejectedValue(new Error('disk full'));
    const camera = screencastCamera({ format: 'png', quality: 100 });
    await camera.start(session, frames, driver);
    const png = Buffer.alloc(24);
    png.writeUInt32BE(0x89504e47);
    png.writeUInt32BE(1, 16);
    png.writeUInt32BE(1, 20);
    listeners.get('Page.screencastFrame')!({
      data: png.toString('base64'),
      sessionId: 1,
      metadata: {},
    });
    // Give an unobserved write rejection a turn before stop joins the pending writes.
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(write.mock.calls.length, 1);
    await assert.rejects(camera.stop(), /disk full/);
    assert.equal(listeners.size, 0);
  });

  it('clears the grant timer when a protocol call rejects before the page advances', async () => {
    vi.useFakeTimers();
    const { session, driver } = cameraSession((_method, params) =>
      params?.policy === 'advance'
        ? Promise.reject(new Error('Chrome closed'))
        : Promise.resolve({}),
    );
    const camera = steppedCamera({ fps: 30, mainThreadAnimations: false });
    await assert.rejects(camera.start(session, frames, driver), /Chrome closed/);
    assert.equal(vi.getTimerCount(), 0);
    await camera.stop();
  });

  it('times out a grant even while its protocol call is pending', async () => {
    vi.useFakeTimers();
    const { session, driver } = cameraSession((_method, params) =>
      params?.policy === 'advance' ? new Promise<never>(() => undefined) : Promise.resolve({}),
    );
    const camera = steppedCamera({ fps: 30, mainThreadAnimations: false });
    const failed = assert.rejects(
      camera.start(session, frames, driver),
      /virtual time did not run/,
    );
    await vi.runAllTimersAsync();
    await failed;
    await camera.stop();
  });

  it('budgets a stepped wait on the page clock while keeping transport calls bounded', async () => {
    const png = Buffer.alloc(24);
    png.writeUInt32BE(0x89504e47);
    png.writeUInt32BE(1, 16);
    png.writeUInt32BE(1, 20);
    const { session, listeners, driver } = cameraSession((method, params) => {
      if (params?.policy === 'advance') {
        queueMicrotask(() => listeners.get('Emulation.virtualTimeBudgetExpired')?.({}));
      }
      return Promise.resolve(
        method === 'Page.captureScreenshot' ? { data: png.toString('base64') } : {},
      );
    });
    const camera = steppedCamera({ fps: 30, mainThreadAnimations: false });
    await camera.start(session, frames, driver);
    try {
      await assert.rejects(
        driver.clock.until((transportBoundMs) => {
          assert.ok(transportBoundMs > 10_030);
          return new Promise<never>(() => undefined);
        }, 30),
        /page wait did not answer after 5 virtual frames/,
      );
    } finally {
      assert.equal((await camera.stop()).frames.length, 6);
    }
  });
});
