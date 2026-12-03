/**
 * A local HTTP server for the stage page, used by `render` (headless capture) and `serve`
 * (a person watching). It serves only the stage page, the pinned fonts, xterm.js from the
 * installed package, and one cast at /recording.cast.
 */

import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import { createRequire } from 'node:module';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { STAGE_DIR } from '../core/paths.js';
import type { Settings } from '../core/settings.js';
import { FACES, fontsDir, stylesheet } from './fonts.js';

const resolvePackage = (name: string): string =>
  dirname(createRequire(import.meta.url).resolve(`${name}/package.json`));
const XTERM_DIR = resolvePackage('@xterm/xterm');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.cast': 'text/plain; charset=utf-8',
  '.json': 'application/json',
};

/** `relative` under `root`, or undefined if it would escape it. */
function within(root: string, relative: string): string | undefined {
  const path = normalize(join(root, relative));
  return path.startsWith(root.endsWith(sep) ? root : root + sep) ? path : undefined;
}

function resolveRoute(pathname: string, castFile: string): string | undefined {
  if (pathname === '/' || pathname === '/terminal.html') {
    return join(STAGE_DIR, 'terminal.html');
  }
  if (pathname === '/recording.cast') {
    return castFile;
  }
  if (pathname.startsWith('/fonts/')) {
    const name = pathname.slice('/fonts/'.length);
    return FACES.some((face) => face.file === name) ? join(fontsDir(), name) : undefined;
  }
  if (pathname.startsWith('/xterm/')) {
    return within(XTERM_DIR, pathname.slice('/xterm/'.length));
  }
  return undefined;
}

/**
 * The decoded path a request to a server on 127.0.0.1:`port` asks for, or the status to
 * refuse it with: 400 for a path that is not valid percent-encoding, which
 * `decodeURIComponent` would throw on and crash the server, and 403 for a Host header
 * that names another server. A page on another site whose name an attacker points at
 * 127.0.0.1 (DNS rebinding) sends its own name as the Host, so it cannot read the cast.
 */
export function requestPath(
  request: Pick<IncomingMessage, 'url' | 'headers'>,
  port: number,
): { path: string } | { status: 400 | 403 } {
  const localHosts = ['127.0.0.1', 'localhost', '[::1]'];
  const host = request.headers.host?.toLowerCase();
  const addressedHere = localHosts.some(
    (name) => host === `${name}:${port}` || (port === 80 && host === name),
  );
  if (!addressedHere) {
    return { status: 403 };
  }
  try {
    return { path: decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname) };
  } catch {
    return { status: 400 };
  }
}

export interface StageServer {
  url: string;
  close(): Promise<void>;
}

export async function startStageServer(castFile: string, port = 0): Promise<StageServer> {
  /** The port the server listens on, known once it does; no request arrives before. */
  let actualPort = port;
  const server: Server = createServer((request, response) => {
    const asked = requestPath(request, actualPort);
    if ('status' in asked) {
      response.writeHead(asked.status).end();
      return;
    }
    const pathname = asked.path;
    if (pathname === '/fonts/fonts.css') {
      response.writeHead(200, { 'content-type': TYPES['.css']!, 'cache-control': 'no-store' });
      response.end(stylesheet());
      return;
    }
    const file = resolveRoute(pathname, castFile);
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    readFile(file).then(
      (body) => {
        response.writeHead(200, {
          'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
          'cache-control': 'no-store',
        });
        response.end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const address = server.address();
  actualPort = typeof address === 'object' && address ? address.port : port;
  return {
    url: `http://127.0.0.1:${actualPort}`,
    close: () =>
      new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      ),
  };
}

/**
 * The stage page's address for a mode and settings. The page takes every value from it
 * and has no defaults of its own, so the settings are the one source.
 */
export function stageAddress(
  serverUrl: string,
  mode: 'capture' | 'play',
  settings: Pick<Settings, 'terminal' | 'video'>,
): string {
  const { terminal, video } = settings;
  const query = new URLSearchParams({
    mode,
    margin: String(video.margin),
    font: String(terminal.font_size),
    family: terminal.font_family,
    lineHeight: String(terminal.line_height),
    theme: JSON.stringify(terminal.theme),
  });
  return `${serverUrl}/terminal.html?${query.toString()}`;
}
