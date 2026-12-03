/**
 * The stage server answers only requests addressed to it, and a malformed request is
 * refused rather than crashing the server that `serve` and `render` depend on.
 */

import assert from 'node:assert/strict';
import { request } from 'node:http';
import { describe, it } from 'vitest';
import { requestPath, startStageServer } from '../src/render/server.js';

/** GET `path` from `port` with the Host header `host`, resolving to the status. */
const get = (port: number, path: string, host: string): Promise<number> =>
  new Promise((resolve, reject) => {
    request({ host: '127.0.0.1', port, path, headers: { host } }, (response) => {
      response.resume();
      resolve(response.statusCode ?? 0);
    })
      .on('error', reject)
      .end();
  });

describe('stage server', () => {
  it('reads a path only from a request addressed to this server', () => {
    const at = (url: string, host: string) => requestPath({ url, headers: { host } }, 8040);
    assert.deepEqual(at('/terminal.html', '127.0.0.1:8040'), { path: '/terminal.html' });
    assert.deepEqual(at('/a%20b', 'localhost:8040'), { path: '/a b' });
    assert.deepEqual(at('/terminal.html', 'attacker.example:8040'), { status: 403 });
    assert.deepEqual(at('/terminal.html', '127.0.0.1:9999'), { status: 403 });
    assert.deepEqual(at('/%E0%A4%A', '127.0.0.1:8040'), { status: 400 });
  });

  it('allows clients to omit the default HTTP port from a local host', () => {
    const request = { url: '/terminal.html', headers: { host: 'LOCALHOST' } };
    assert.deepEqual(requestPath(request, 80), { path: '/terminal.html' });
    assert.deepEqual(requestPath(request, 8040), { status: 403 });
    assert.deepEqual(requestPath({ ...request, headers: { host: 'example.invalid' } }, 80), {
      status: 403,
    });
  });

  it('refuses a malformed path and keeps serving', async () => {
    const server = await startStageServer('missing.cast');
    const port = Number(new URL(server.url).port);
    try {
      const host = `127.0.0.1:${port}`;
      assert.equal(await get(port, '/%E0%A4%A', host), 400);
      assert.equal(await get(port, '/terminal.html', 'attacker.example'), 403);
      assert.equal(await get(port, '/terminal.html', host), 200);
    } finally {
      await server.close();
    }
  });
});
