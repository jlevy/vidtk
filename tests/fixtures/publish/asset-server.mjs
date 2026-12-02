// A local stand-in for the hosts a delivery set is served from, so the browser, pypi-camo,
// and publishing tests read the files over HTTP without contacting anything else. One
// directory is served three ways:
//
// - `/<owner>/<repo>/releases/download/<tag>/<name>`, a GitHub release asset URL, answers
//   302 to `/release-assets/<name>` with `text/html` and `x-content-type-options:
//   nosniff`; that answers 200 with `application/octet-stream` and `content-disposition:
//   attachment`. These are the headers a real release asset answers with (read with curl
//   on 2026-12-02; `vidtk guide github` lists them).
// - `/user-attachments/assets/<id>`, a GitHub attachment URL, answers 302 to
//   `/attachment-store/<id>`, which answers 200 with the file's own type (`image/webp` and
//   so on), as GitHub's storage does (read with curl on 2026-12-02). GitHub names each
//   upload with an opaque id; a test gives a file such a name to stand in for one. A name
//   with no extension is typed by its first bytes.
// - `/static/<name>`, any other host serving files by name, answers like attachment storage.
//
// Files are read on every request, so a test changes what the host holds by changing the
// directory. Pages registered with `page()` are served as HTML from the same origin, so a
// page can read its images' pixels back.
//
// `node asset-server.mjs <dir> <shell command>` serves <dir>, runs the command with
// ASSETS set to the server's origin, then stops: the golden sessions' `with-assets`.

import { Buffer } from 'node:buffer';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { basename, extname, join } from 'node:path';
import process from 'node:process';
import { pathToFileURL, URL } from 'node:url';

const TYPES = {
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp4': 'video/mp4',
  '.json': 'application/json',
};

const RELEASE_ASSET = /^\/[^/]+\/[^/]+\/releases\/download\/[^/]+\/([^/]+)$/;
const ATTACHMENT = /^\/user-attachments\/assets\/([^/]+)$/;

/** A file's type: by its extension, or for a name with none, by its first bytes. */
function typeOf(name, bytes) {
  const known = TYPES[extname(name)];
  if (known !== undefined || extname(name) !== '') {
    return known ?? 'application/octet-stream';
  }
  const head = bytes.subarray(0, 12).toString('latin1');
  const sniffed = [
    ['image/png', head.startsWith('\x89PNG')],
    ['image/gif', head.startsWith('GIF8')],
    ['image/webp', head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP'],
    ['video/mp4', head.slice(4, 8) === 'ftyp'],
    ['application/json', head.startsWith('{')],
  ].find(([, matches]) => matches);
  return sniffed === undefined ? 'application/octet-stream' : sniffed[0];
}

/** Serve the files in `dir`; see the comment above. */
export async function startAssetServer(dir) {
  const pages = new Map();
  const log = [];
  const file = (name) => {
    try {
      return readFileSync(join(dir, basename(name)));
    } catch {
      return null;
    }
  };
  const send = (res, head, status, headers, body = '') => {
    res.writeHead(status, { 'content-length': String(Buffer.byteLength(body)), ...headers });
    res.end(head ? undefined : body);
  };
  const server = createServer((req, res) => {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const head = req.method === 'HEAD';
    const release = RELEASE_ASSET.exec(path);
    const attachment = ATTACHMENT.exec(path);
    const typed = path.startsWith('/attachment-store/') || path.startsWith('/static/');
    let status = 404;
    if (pages.has(path)) {
      status = 200;
      send(res, head, status, { 'content-type': 'text/html; charset=utf-8' }, pages.get(path));
    } else if (release !== null) {
      status = 302;
      send(res, head, status, {
        location: `/release-assets/${release[1]}`,
        'content-type': 'text/html; charset=utf-8',
        'x-content-type-options': 'nosniff',
      });
    } else if (attachment !== null) {
      status = 302;
      send(res, head, status, {
        location: `/attachment-store/${attachment[1]}`,
        'content-type': 'text/html; charset=utf-8',
      });
    } else if (path.startsWith('/release-assets/') && file(path) !== null) {
      status = 200;
      send(
        res,
        head,
        status,
        {
          'content-type': 'application/octet-stream',
          'content-disposition': `attachment; filename=${basename(path)}`,
        },
        file(path),
      );
    } else if (typed && file(path) !== null) {
      status = 200;
      send(
        res,
        head,
        status,
        { 'content-type': typeOf(path, file(path)) },
        file(path),
      );
    } else {
      send(res, head, status, { 'content-type': 'text/plain' }, 'not found');
    }
    log.push(`${req.method ?? 'GET'} ${path} ${status}`);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    base: `http://127.0.0.1:${port}`,
    page: (path, html) => {
      pages.set(path, html);
    },
    log,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [dir, command] = process.argv.slice(2);
  if (dir === undefined || command === undefined) {
    process.stderr.write('usage: with-assets <dir> <shell command>\n');
    process.exit(2);
  }
  const server = await startAssetServer(dir);
  const child = spawn('sh', ['-c', command], {
    stdio: 'inherit',
    env: { ...process.env, ASSETS: server.base },
  });
  const code = await new Promise((resolve) => child.on('exit', (status) => resolve(status ?? 1)));
  await server.close();
  process.exit(code);
}
