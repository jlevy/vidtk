/**
 * The macOS host's line protocol (src/backends/macos/host.ts), against stand-in hosts:
 * Node scripts written here, so neither Swift nor macOS is needed. Ported from gui-demo's
 * `tests/host.test.mjs`.
 */

import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it, vi } from 'vitest';
import { stopAll } from '../src/gui/lifecycle.js';
import { connectHost, type HostSession } from '../src/backends/macos/host.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-host-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const WINDOW = { width: 100, height: 80, scale: 2, theme: 'light' } as const;
const READY = JSON.stringify({
  event: 'ready',
  engine: {
    name: 'WKWebView',
    webkit_bundle_version: '1',
    macos: '26.0.0',
    occlusion_detection_disabled: true,
  },
  backing_scale: 1,
  pid: 1,
  content: { width: 100, height: 80 },
  title_bar_points: 32,
});
// Each failure below must arrive long before the host's bounds (15 s a command, 30 s to be
// ready), which is what it would take without its handling.
const QUICK = { timeout: 5_000 };

/** An executable stand-in host that runs `body` in Node. */
function standIn(name: string, body: string): string {
  const file = join(root, name);
  writeFileSync(file, `#!${process.execPath}\n${body}\n`, { mode: 0o755 });
  return file;
}

/** A stand-in that says it is ready and answers each command with `answer(command)`. */
function answering(name: string, answer: string): string {
  return standIn(
    name,
    `console.log(${JSON.stringify(READY)});
     const answer = ${answer};
     require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
       const command = JSON.parse(line);
       console.log(JSON.stringify({ id: command.id, ...answer(command) }));
     });`,
  );
}

async function withHost<T>(binary: string, use: (host: HostSession) => Promise<T>): Promise<T> {
  const host = await connectHost(binary, { window: WINDOW });
  try {
    return await use(host);
  } finally {
    await host.close();
  }
}

describe('connectHost', () => {
  it('stops a host that ignores EOF before its ready event', { timeout: 15_000 }, async () => {
    const marker = join(root, 'waiting-host.pid');
    const binary = standIn(
      'waiting-host',
      `require('node:fs').writeFileSync(${JSON.stringify(marker)}, String(process.pid));
       process.stdin.resume();
       setInterval(() => {}, 1000);`,
    );
    const result = connectHost(binary, { window: WINDOW }).then(
      () => 'ready',
      (error: unknown) => String(error),
    );
    try {
      await vi.waitFor(
        () => {
          assert.ok(existsSync(marker));
        },
        { timeout: 5000 },
      );
      const pid = Number(readFileSync(marker, 'utf8'));
      await stopAll();
      assert.throws(() => process.kill(pid, 0), { code: 'ESRCH' });
      assert.match(await result, /exited \(SIGKILL\)/);
    } finally {
      if (existsSync(marker)) {
        const pid = Number(readFileSync(marker, 'utf8'));
        try {
          process.kill(pid, 'SIGKILL');
        } catch {
          // The host was already cleaned up.
        }
      }
      await result;
    }
  });

  it('refuses a host that reports another content size at startup', QUICK, async () => {
    const host = answering('wrong-size', '() => ({ ok: true, value: null })');
    await assert.rejects(
      connectHost(host, { window: { ...WINDOW, width: 140 } }),
      /100x80 content viewport; requested 140x80/,
    );
  });

  it('fails at once when the host exits before it is ready, with what it said', QUICK, async () => {
    const host = standIn('exits', 'process.stderr.write("no window server\\n"); process.exit(3);');
    await assert.rejects(connectHost(host, { window: WINDOW }), /exited \(3\): no window server/);
  });

  it('fails the open, not the process, when the host cannot be started', QUICK, async () => {
    await assert.rejects(connectHost(join(root, 'no-such-host'), { window: WINDOW }), /ENOENT/);
  });

  it('keeps the scale the take asked for, whatever the display draws at', QUICK, async () => {
    const host = answering('scale', '() => ({ ok: true, value: null })');
    await withHost(host, (session) => {
      assert.equal(session.window.scale, 2);
      assert.equal(session.ready.backing_scale, 1);
      assert.equal(session.version, 'WKWebView 1 on macOS 26.0.0');
      return Promise.resolve();
    });
  });

  it('counts the web content process a state names among the take processes', QUICK, async () => {
    const host = answering(
      'state',
      `() => ({ ok: true, value: { app_active: false, dropped: 0, first_responder: "WKWebView",
        occlusion_visible: true, web_process_pid: 77 } })`,
    );
    await withHost(host, async (session) => {
      assert.deepEqual(session.processes(), { pids: [1], paths: [host] });
      await session.state();
      assert.deepEqual(session.processes(), { pids: [1, 77], paths: [host] });
    });
  });

  it('answers a command by its id, with the page value as JSON carries it', QUICK, async () => {
    const host = answering('echo', '() => ({ ok: true, value: JSON.stringify({ six: 6 * 7 }) })');
    await withHost(host, async (session) => {
      assert.deepEqual(await session.evaluate('({ six: 6 * 7 })'), { six: 42 });
    });
  });

  it('rejects a command whose reply has the wrong shape', QUICK, async () => {
    // A stopCapture answered with nothing, as an older host would.
    const host = answering('shapeless', '() => ({ ok: true, value: null })');
    await withHost(host, async (session) => {
      await assert.rejects(session.stopCapture(), /stopCapture: the macOS host answered null/);
    });
  });

  it('rejects a command the host failed, with its error', QUICK, async () => {
    const host = answering('refuses', '(c) => ({ ok: false, error: `unknown op ${c.op}` })');
    await withHost(host, async (session) => {
      await assert.rejects(session.state(), /unknown op state/);
    });
  });

  it('fails the command waiting when the host could not read a line', QUICK, async () => {
    const host = standIn(
      'unreadable',
      `console.log(${JSON.stringify(READY)});
       require("node:readline").createInterface({ input: process.stdin }).on("line", () => {
         console.log(JSON.stringify({ id: null, ok: false, error: "not a JSON object: ..." }));
       });`,
    );
    await withHost(host, async (session) => {
      await assert.rejects(session.evaluate('1'), /could not read a command: not a JSON object/);
    });
  });

  it('fails the host on a JSON line the protocol does not have', QUICK, async () => {
    const host = standIn(
      'stranger',
      `console.log(${JSON.stringify(READY)});
       require("node:readline").createInterface({ input: process.stdin }).on("line", () => {
         console.log(JSON.stringify({ event: "surprise" }));
       });`,
    );
    await withHost(host, async (session) => {
      await assert.rejects(session.evaluate('1'), /a line the protocol does not have/);
      // and every command after it
      await assert.rejects(session.state(), /a line the protocol does not have/);
    });
  });

  it('skips a line that is not JSON, as a framework may print one', QUICK, async () => {
    const host = standIn(
      'chatty',
      `console.log("WebKit says hello");
       console.log(${JSON.stringify(READY)});
       require("node:readline").createInterface({ input: process.stdin }).on("line", (line) => {
         console.log("still chatty");
         console.log(JSON.stringify({ id: JSON.parse(line).id, ok: true, value: "1" }));
       });`,
    );
    await withHost(host, async (session) => {
      assert.equal(await session.evaluate('1'), 1);
    });
  });

  it('fails the command, not the process, when the host closed its input', QUICK, async () => {
    // It stops reading before it says it is ready, so the command's write meets a closed pipe.
    const host = standIn(
      'deaf',
      `require("node:fs").closeSync(0);
       console.log(${JSON.stringify(READY)});
       setTimeout(() => process.exit(0), 1000);`,
    );
    await withHost(host, async (session) => {
      await assert.rejects(session.evaluate('1'), /the macOS host.s input failed: .*EPIPE/);
    });
  });

  it('sends the DevTools calls the driver makes as host commands', QUICK, async () => {
    const log = join(root, 'commands.jsonl');
    const host = answering(
      'recorder',
      `(c) => {
         require("node:fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(c) + "\\n");
         return { ok: true, value: c.op === "screenshot" ? "UE5H" : null };
       }`,
    );
    await withHost(host, async (session) => {
      await session.send('Input.dispatchKeyEvent', {
        type: 'keyDown',
        key: '!',
        code: 'Digit1',
        windowsVirtualKeyCode: 49,
        text: '!',
        modifiers: 8,
      });
      assert.deepEqual(await session.send('Page.captureScreenshot', { format: 'png' }), {
        data: 'UE5H',
      });
    });
    const sent = readFileSync(log, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.deepEqual(sent, [
      {
        id: 1,
        op: 'key',
        type: 'down',
        keyCode: 0x12,
        characters: '!',
        ignoring: '1',
        modifiers: ['shift'],
      },
      { id: 2, op: 'screenshot' },
    ]);
  });
});
