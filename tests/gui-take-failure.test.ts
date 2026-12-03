/**
 * A GUI take whose camera fails while it films must end in an error, never a crash, and
 * stop what it started. A stand-in session plays Chrome's part (the page helper's answers
 * and one screencast frame), and a read-only frames directory stands in for a full disk,
 * so the frame's write fails mid-take. The scenario's server is a real process, so its
 * stop is seen from outside. `tests/gui-e2e.test.ts` does the same in a real Chrome, and
 * checks that Chrome's process and profile are gone too.
 */

import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import type { Camera, GuiBackend } from '../src/backends/camera.js';
import { screencastCamera } from '../src/backends/chrome/camera-screencast.js';
import type { ChromeSession } from '../src/backends/chrome/session.js';
import { guiTake } from '../src/gui/take.js';
import { loadAnyScenario } from '../src/scenario/load.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-take-failure-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A port nothing listens on, from the system. */
async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
  assert.ok(typeof address === 'object' && address !== null);
  return address.port;
}

/** Whether something accepts a connection on `port`. */
function listening(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ port, host: '127.0.0.1' });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => {
      resolve(false);
    });
  });
}

/** A one-pixel PNG's first bytes: enough for the screencast camera to read its size. */
function png(): Buffer {
  const image = Buffer.alloc(24);
  image.writeUInt32BE(0x89504e47, 0);
  image.writeUInt32BE(1, 16);
  image.writeUInt32BE(1, 20);
  return image;
}

/**
 * The page helper's answers, by the call the driver makes: a page that is ready, still,
 * and logs nothing.
 */
function answer(expression: string): unknown {
  const now = Date.now();
  const answers: [RegExp, unknown][] = [
    [/^typeof window\.__vidtk/, true],
    [/\.epoch\(\)$/, now],
    [/\.wallAhead\(\)$/, 0],
    [/\.mark\(\)$/, 0],
    [/\.wait\(/, { ok: true, input: null, first_change: null, resolved: now, frames: 4 }],
    [/\.drain\(\)$/, { inputs: [], frames: [], regions: [], busy: [], fetches: [] }],
    [/\.visibleText\(\)$/, { title: '', text: '' }],
  ];
  const found = answers.find(([pattern]) => pattern.test(expression));
  if (found === undefined) {
    throw new Error(`the stand-in page has no answer for ${expression}`);
  }
  return found[1];
}

describe('a GUI take whose camera fails while it films', () => {
  it('records the failure, closes the session, and stops the server', async () => {
    const port = await freePort();
    const scenarioDir = mkdtempSync(join(root, 'scenario-'));
    writeFileSync(
      join(scenarioDir, 'server.mjs'),
      "import { createServer } from 'node:http';\n" +
        "createServer((_q, s) => s.end('ok')).listen(Number(process.argv[2]), '127.0.0.1');\n",
    );
    writeFileSync(join(scenarioDir, 'targets.yaml'), 'targets: {}\nwaits: {}\n');
    writeFileSync(
      join(scenarioDir, 'take.yaml'),
      [
        'title: a camera that fails',
        `url: http://127.0.0.1:${String(port)}/`,
        'video: { backend: chrome }',
        'targets: targets.yaml',
        `server: { run: node server.mjs ${String(port)}, ready: "http://127.0.0.1:${String(port)}/", timeout: 10 }`,
        'window: { width: 320, height: 200 }',
        'hold: 0',
        'tail: 0',
        'steps:',
        '  - wait: still',
        '',
      ].join('\n'),
    );
    const loaded = loadAnyScenario(join(scenarioDir, 'take.yaml'), {});
    assert.ok(loaded.backend !== 'terminal');

    // Set by the camera when it starts; read in the stand-in session and at the end.
    const filmed: { frames: string | null } = { frames: null };
    let screencast: ((params: Record<string, unknown>) => void) | null = null;
    let closed = 0;
    const session: ChromeSession = {
      window: { width: 320, height: 200, scale: 1, theme: 'light' },
      version: 'stand-in',
      send: <T>(method: string): Promise<T> =>
        Promise.resolve((method === 'Page.captureScreenshot' ? { data: '' } : {}) as T),
      call: (method: string) => {
        if (method === 'Page.startScreencast') {
          // The first frame arrives once filming starts, and its write fails: the frames
          // directory is read-only, as a full disk would refuse it.
          setImmediate(() => {
            chmodSync(filmed.frames!, 0o500);
            screencast?.({ data: png().toString('base64'), sessionId: 1, metadata: {} });
          });
        }
        return Promise.resolve({});
      },
      on: (method, listener) => {
        if (method === 'Page.screencastFrame') {
          screencast = listener;
        }
        return () => {
          screencast = null;
        };
      },
      evaluate: <T>(expression: string): Promise<T> => Promise.resolve(answer(expression) as T),
      close: () => {
        closed += 1;
        return Promise.resolve();
      },
    };
    const backend: GuiBackend<ChromeSession> = {
      name: 'chrome',
      open: () => Promise.resolve(session),
      camera: (): Camera<ChromeSession> => {
        const camera = screencastCamera({ format: 'png', quality: 100 });
        return {
          ...camera,
          start: (opened, frames, driver) => {
            filmed.frames = frames;
            return camera.start(opened, frames, driver);
          },
        };
      },
    };

    const unhandled: unknown[] = [];
    const note = (reason: unknown): void => {
      unhandled.push(reason);
    };
    process.on('unhandledRejection', note);
    try {
      const receipt = await guiTake(loaded.scenario, {
        out: join(root, 'failed.take'),
        backend,
      });
      // A turn for a rejection nothing handled to be reported.
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(unhandled, [], 'a camera failure must not escape the take');
      assert.equal(receipt.ok, false);
      assert.match(receipt.failures.join('\n'), /camera: .*(EACCES|permission denied)/i);
      assert.equal(closed, 1, 'the session was closed once');
      assert.equal(await listening(port), false, 'the server was stopped');
    } finally {
      process.off('unhandledRejection', note);
      const keptFrames = join(root, 'failed.take', 'frames');
      for (const frames of [filmed.frames, keptFrames]) {
        if (frames !== null && existsSync(frames)) {
          chmodSync(frames, 0o700);
        }
      }
    }
  });
});
