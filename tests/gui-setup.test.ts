/**
 * What a GUI take starts before it films and stops after (src/gui/setup.ts,
 * src/gui/lifecycle.ts): setup commands run in the scenario's directory with only the
 * allowlisted environment, a server is ready only when its address answers, a failed start
 * says why with the server's own output, and every stop runs once, newest first.
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { afterAll, describe, it } from 'vitest';
import { CliError } from '../src/core/errors.js';
import { onStop, stopAll } from '../src/gui/lifecycle.js';
import { runSetup, startServer } from '../src/gui/setup.js';
import type { GuiScenario } from '../src/scenario/gui.js';
import { loadAnyScenario } from '../src/scenario/load.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-gui-setup-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

/** A server script: answers 200 on the port it is given, or exits with a code at once. */
const SERVER = `
const [port, exitCode] = process.argv.slice(2);
if (exitCode !== undefined) {
  console.error('cannot bind: pretend');
  process.exit(Number(exitCode));
}
require('node:http').createServer((q, s) => s.end('ok')).listen(Number(port), '127.0.0.1');
`;
writeFileSync(join(root, 'server.cjs'), SERVER);
const NODE = JSON.stringify(process.execPath);

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const probe = createServer().listen(0, '127.0.0.1', () => {
      const address = probe.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      probe.close(() => {
        resolve(port);
      });
    });
  });
}

let counter = 0;
function scenario(header: string): GuiScenario {
  const file = join(root, `case${String(counter++)}.yaml`);
  writeFileSync(
    file,
    `title: setup\nurl: http://127.0.0.1:1/\nvideo: { backend: chrome }\n` +
      `targets: { targets: { go: '#go' } }\n${header}\nsteps:\n  - click: go\n`,
  );
  return loadAnyScenario(file, {}).scenario as GuiScenario;
}

const answers = async (url: string): Promise<boolean> =>
  fetch(url).then(
    async (response) => {
      await response.body?.cancel();
      return response.ok;
    },
    () => false,
  );

describe('setup commands', () => {
  it('run in order in the scenario directory, with only the allowed environment', () => {
    process.env.VIDTK_TEST_SECRET = 'leaked';
    try {
      runSetup(
        scenario(
          `env: { GREETING: hi }\nsetup:\n  - echo one > out.txt\n` +
            `  - echo "$GREETING \${VIDTK_TEST_SECRET-unset}" >> out.txt`,
        ),
        () => undefined,
      );
    } finally {
      delete process.env.VIDTK_TEST_SECRET;
    }
    assert.equal(readFileSync(join(root, 'out.txt'), 'utf8'), 'one\nhi unset\n');
  });

  it('stop at the first failure, which names the command and shows its output', () => {
    const ran: string[] = [];
    assert.throws(
      () => {
        runSetup(scenario(`setup:\n  - echo trouble >&2; exit 4\n  - touch never`), (line) =>
          ran.push(line),
        );
      },
      (error: unknown) =>
        error instanceof CliError &&
        error.exitCode === 1 &&
        error.message.includes('setup command failed (exit 4): echo trouble') &&
        error.message.endsWith('trouble'),
    );
    assert.deepEqual(ran, ['setup: echo trouble >&2; exit 4']);
  });
});

describe('the server', () => {
  it('is none when the scenario names none', async () => {
    assert.equal(await startServer(scenario(''), () => undefined), null);
  });

  it('is ready once its address answers, and is gone after its stop', async () => {
    const port = await freePort();
    const ready = `http://127.0.0.1:${String(port)}/`;
    const server = await startServer(
      scenario(`server: { run: '${NODE} server.cjs ${String(port)}', ready: '${ready}' }`),
      () => undefined,
    );
    assert.ok(server !== null);
    assert.equal(await answers(ready), true);
    await server.stop();
    await server.stop(); // a second stop is a no-op
    assert.equal(await answers(ready), false);
  });

  it('that exits before it answers fails with its exit status and output', async () => {
    const port = await freePort();
    await assert.rejects(
      startServer(
        scenario(
          `server: { run: '${NODE} server.cjs ${String(port)} 3', ready: 'http://127.0.0.1:${String(port)}/' }`,
        ),
        () => undefined,
      ),
      (error: unknown) =>
        error instanceof CliError &&
        error.message.includes('exited (3) before') &&
        error.message.includes('cannot bind: pretend'),
    );
  });

  it('that never answers fails after its timeout, saying what it answered', async () => {
    const port = await freePort();
    const started = Date.now();
    await assert.rejects(
      startServer(
        scenario(
          `server: { run: 'sleep 30', ready: 'http://127.0.0.1:${String(port)}/', timeout: 0.5 }`,
        ),
        () => undefined,
      ),
      /was not ready in 0\.5 s: .* gave no answer/,
    );
    // The failed start stopped the server: `sleep 30` did not hold the test up.
    assert.ok(Date.now() - started < 10_000);
  });
});

describe('stops', () => {
  it('waits for take cleanup on CLI interruption', { timeout: 20_000 }, async () => {
    const port = await freePort();
    const url = `http://127.0.0.1:${port}/`;
    writeFileSync(
      join(root, 'starting.cjs'),
      `require('node:http').createServer((request, response) => {
        response.writeHead(503).end();
        if (request.url === '/stop') process.exit(0);
      }).listen(${port}, '127.0.0.1');`,
    );
    const { file } = scenario(`server: { run: '${NODE} starting.cjs', ready: '${url}' }`);
    const cli = join(import.meta.dirname, '..', 'dist', 'src', 'cli', 'main.js');
    const out = join(root, 'interrupt.take');
    const child = spawn(process.execPath, [cli, '--json', 'take', file, '--output', out], {
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    const closed = new Promise<number | null>((resolve) => child.once('close', resolve));
    let stderr = '';
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    try {
      let response: Response | undefined;
      for (let attempt = 0; attempt < 100 && response === undefined; attempt += 1) {
        response = await fetch(url, { signal: AbortSignal.timeout(500) }).catch(() => undefined);
        await delay(50);
      }
      assert.equal(response?.status, 503, stderr);
      await response.body?.cancel();
      assert.ok(child.kill('SIGINT'));
      assert.equal(await closed, 130, stderr);
      await assert.rejects(fetch(url, { signal: AbortSignal.timeout(500) }));
      assert.ok(readdirSync(root).every((name) => !name.includes('interrupt.take')));
    } finally {
      child.kill('SIGKILL');
      // A failed assertion must not leave even the pre-fix detached fixture running.
      await fetch(`${url}stop`, { signal: AbortSignal.timeout(500) }).catch(() => undefined);
      await closed;
    }
  });

  it('waits for an in-progress stop when the command is interrupted', async () => {
    let finish!: () => void;
    const cleanup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const stop = onStop(() => cleanup);
    const closing = stop();
    let stopped = false;
    const interrupted = stopAll().then(() => {
      stopped = true;
    });
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.equal(stopped, false);
    finish();
    await Promise.all([closing, interrupted]);
    assert.equal(stopped, true);
  });

  it('run newest first, each once, and one that throws does not keep the rest', async () => {
    const order: string[] = [];
    const reports: string[] = [];
    onStop(() => {
      order.push('first');
    });
    const second = onStop(() => {
      order.push('second');
    });
    onStop(() => {
      throw new Error('broken');
    });
    onStop(() => {
      order.push('fourth');
    });
    await second();
    await stopAll((message) => reports.push(message));
    await stopAll((message) => reports.push(message));
    assert.deepEqual(order, ['second', 'fourth', 'first']);
    assert.deepEqual(reports, ['stop failed: broken']);
  });
});
