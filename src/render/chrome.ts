/**
 * One headless Chrome with one page, driven over the DevTools Protocol directly.
 *
 * Ported from Metabrowser's gui-demo (`explorations/gui-demo/backends/chrome/browser.mjs`
 * and the session it builds on, `tests/dom/chrome-session.mjs`): start Chrome on a
 * profile of its own, read its port from DevToolsActivePort, open a socket to its page,
 * and bound every protocol call, so a Chrome that stops answering fails the run instead
 * of holding it. vidtk drives Chrome this way rather than through Playwright so that it
 * has no browser-automation dependency at all: Node's own WebSocket is the transport.
 *
 * The launch flags are the ones the terminal pipeline captured its frames with when it
 * used playwright-core 1.63, kept so the same cast renders to the same pixels
 * (scripts/ci/same-frames.sh) and Chrome starts where it started then, as root and in a
 * container. Flags that only quieten a browser (no first-run page, no sync, no keychain
 * prompt) are kept for the same reason they were there: none of them may change a frame.
 * tests/chrome-args.test.ts holds them to Playwright's own list.
 */

import type { ChildProcess } from 'node:child_process';
import { spawn } from '../core/commands.js';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CliError } from '../core/errors.js';
import { whichProgram } from '../core/tools.js';
import { onStop } from '../gui/lifecycle.js';

/**
 * The bound on one protocol call. A screenshot of a 2× terminal stage answers in well
 * under a second; a call with no answer in this long is a hang and must fail the run.
 */
export const SEND_BOUND_MS = 15_000;

/**
 * The bound on one start, from the spawn to an open socket. gui-demo's session measured
 * warm starts at 0.5 to 3.1 s and cold first starts on CI runners up to about 29 s, and a
 * cold first start on a GitHub ubuntu-26.04 runner (image 20261122.9.1, run 46946257523)
 * took past 30 s: Chrome wrote its first stderr line about 20 s after the spawn and no
 * port by 30 s. Twice that, so a cold runner is slow rather than a failure; a hang still fails.
 */
export const START_BOUND_MS = 60_000;

/** How long Chrome is given to exit after SIGTERM, then again after SIGKILL. */
const EXIT_WAIT_MS = 5_000;
const GRACEFUL_CLOSE_MS = 2_000;
const PROFILE_SETTLE_MS = 200;
const POLL_MS = 50;
/** The end of Chrome's stderr kept to explain a failed start. */
const STDERR_TAIL_CHARS = 3_000;

/** Features Playwright 1.63 disabled; PaintHolding is the one that touches painting. */
const DISABLED_FEATURES = [
  'AvoidUnnecessaryBeforeUnloadCheckSync',
  'DestroyProfileOnBrowserClose',
  'DialMediaRouteProvider',
  'GlobalMediaControls',
  'HttpsUpgrades',
  'LensOverlay',
  'MediaRouter',
  'PaintHolding',
  'ThirdPartyStoragePartitioning',
  'BlockOriginHeaderModificationOnRedirect',
  'Translate',
  'OptimizationHints',
];

/**
 * Flags for repeatable pixels, for a page that keeps its timers with no window shown, and
 * for a start wherever Playwright started Chrome. Playwright passed `--no-sandbox` unless
 * asked not to: Chrome refuses to start as root with its sandbox, as in a default Docker
 * container, and its sandbox needs user namespaces a container may not grant.
 * `--disable-dev-shm-usage` keeps shared memory out of /dev/shm, which Docker sizes at
 * 64 MB.
 */
export const CAPTURE_ARGS: readonly string[] = [
  '--headless=new',
  '--no-sandbox',
  '--disable-dev-shm-usage',
  '--force-color-profile=srgb',
  '--font-render-hinting=none',
  '--hide-scrollbars',
  '--enable-unsafe-swiftshader',
  '--enable-features=CDPScreenshotNewSurface',
  `--disable-features=${DISABLED_FEATURES.join(',')}`,
  '--blink-settings=primaryHoverType=2,availableHoverTypes=2,primaryPointerType=4,availablePointerTypes=4',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-default-apps',
  '--disable-extensions',
  '--disable-sync',
  '--disable-breakpad',
  '--disable-field-trial-config',
  '--metrics-recording-only',
  '--mute-audio',
  '--no-first-run',
  '--no-default-browser-check',
  '--password-store=basic',
  '--use-mock-keychain',
];

const MAC_CANDIDATES = [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
];
const PATH_CANDIDATES = [
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'chrome',
];

/** The Chrome to launch: an explicit path, then CHROME_PATH, then the usual install places. */
export function findChrome(
  explicit?: string,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  const named = explicit ?? env.CHROME_PATH;
  if (named) {
    return named;
  }
  if (process.platform === 'darwin') {
    const found = MAC_CANDIDATES.find((candidate) => existsSync(candidate));
    if (found) {
      return found;
    }
  }
  for (const name of PATH_CANDIDATES) {
    const found = whichProgram(name, env.PATH ?? '');
    if (found) {
      return found;
    }
  }
  return undefined;
}

/** A protocol result, as Chrome sends it. */
type Result = Record<string, unknown>;

interface ProtocolMessage {
  id?: number;
  method?: string;
  params?: Result;
  result?: Result;
  error?: { message: string };
}

/** One page of a running headless Chrome. */
export interface ChromePage {
  /** Send one protocol command and wait, at most `boundMs`, for its result. */
  send(method: string, params?: Result, boundMs?: number): Promise<Result>;
  /** Evaluate an expression in the page, awaiting a promise, and return its value. */
  evaluate<T>(expression: string, boundMs?: number): Promise<T>;
  /**
   * Call `listener` with the parameters of each `method` event Chrome sends, such as
   * `Page.screencastFrame`, until the returned function is called.
   */
  on(method: string, listener: (params: Result) => void): () => void;
  /** Chrome's product string, such as `HeadlessChrome/152.0.7977.83`. */
  readonly version: string;
  close(): Promise<void>;
}

const pause = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** Wait for `exited`, at most `ms`, clearing the bound so it never holds the process open. */
async function exitedWithin(exited: Promise<unknown>, ms: number): Promise<void> {
  let bound: NodeJS.Timeout | undefined;
  await Promise.race([exited, new Promise((resolve) => (bound = setTimeout(resolve, ms)))]);
  clearTimeout(bound);
}

/** Signal the private POSIX group while its browser leader still belongs to us. */
function signalChrome(chrome: ChildProcess, signal: NodeJS.Signals): void {
  if (chrome.pid === undefined || chrome.exitCode !== null || chrome.signalCode !== null) {
    return;
  }
  if (process.platform === 'win32') {
    chrome.kill(signal);
    return;
  }
  try {
    process.kill(-chrome.pid, signal);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ESRCH') {
      throw error;
    }
  }
}

function removeProfile(profile: string): void {
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}

/** Every Chrome this process started and has not stopped, with its profile directory. */
const running = new Map<ChildProcess, string>();
let killOnExit = false;

/**
 * Kill every Chrome still running, and remove its profile, as this process exits: after a
 * command failed, at `process.exit`, or from a signal handler that exits. An exit listener
 * runs no asynchronous work, so the kill and the removal are synchronous; a Chrome that
 * outlived vidtk would keep its profile, and a port, until someone found it.
 */
function killRunning(): void {
  for (const [chrome, profile] of running) {
    signalChrome(chrome, 'SIGKILL');
    removeProfile(profile);
  }
  running.clear();
}

/** How many Chromes this process has started and not stopped; for tests. */
export function runningChromes(): number {
  return running.size;
}

async function stopChrome(
  chrome: ChildProcess,
  exited: Promise<unknown>,
  streamsClosed: Promise<unknown>,
): Promise<void> {
  const browserRunning = (): boolean =>
    chrome.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null;
  signalChrome(chrome, 'SIGTERM');
  if (browserRunning()) {
    await exitedWithin(exited, EXIT_WAIT_MS);
  }
  signalChrome(chrome, 'SIGKILL');
  if (browserRunning()) {
    await exitedWithin(exited, EXIT_WAIT_MS);
  }
  if (chrome.pid !== undefined) {
    await exitedWithin(streamsClosed, GRACEFUL_CLOSE_MS);
  }
  // A helper outside the group can hold the pipe open beyond the wait.
  chrome.stderr?.destroy();
  if (browserRunning()) {
    throw new CliError('Chrome did not exit after SIGKILL', 1);
  }
}

/**
 * Start Chrome with one blank page, a profile of its own in the system temporary
 * directory, and `args` after the capture flags. The profile is removed on close.
 */
export async function launchChrome(
  executable: string,
  args: readonly string[] = [],
): Promise<ChromePage> {
  const began = Date.now();
  const deadline = began + START_BOUND_MS;
  const profile = mkdtempSync(join(tmpdir(), 'vidtk-chrome-'));
  const chrome = spawn(
    executable,
    [
      ...CAPTURE_ARGS,
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      ...args,
      'about:blank',
    ],
    { detached: process.platform !== 'win32', stdio: ['ignore', 'ignore', 'pipe'] },
  );
  // Registered before anything can fail, so no path out of this process leaves it running.
  if (!killOnExit) {
    killOnExit = true;
    process.once('exit', killRunning);
  }
  running.set(chrome, profile);
  let spawnError: Error | undefined;
  chrome.once('error', (error) => {
    spawnError = error;
  });
  let tail = '';
  chrome.stderr.on('data', (chunk: Buffer) => {
    tail = `${tail}${chunk.toString()}`.slice(-STDERR_TAIL_CHARS);
  });
  const exited = new Promise((resolve) => chrome.once('exit', resolve));
  const streamsClosed = new Promise((resolve) => chrome.once('close', resolve));
  const ended = (): boolean => chrome.exitCode !== null || chrome.signalCode !== null;
  const stopProcess = onStop(async () => {
    await stopChrome(chrome, exited, streamsClosed);
    removeProfile(profile);
    // A helper already in a filesystem operation may finish it during shutdown.
    await pause(PROFILE_SETTLE_MS);
    removeProfile(profile);
    running.delete(chrome);
  });
  const fail = async (why: string): Promise<never> => {
    await stopProcess();
    const stderr = tail.trim() ? `\nChrome's stderr, the end:\n${tail.trimEnd()}` : '';
    throw new CliError(`cannot start Chrome (${executable}): ${why}${stderr}`);
  };

  // Chrome writes DevToolsActivePort, the port and then a path, and answers on the port a
  // moment later, so wait for the whole file and then for an answer.
  const portFile = join(profile, 'DevToolsActivePort');
  let port: string | undefined;
  while (port === undefined) {
    const lines = existsSync(portFile) ? readFileSync(portFile, 'utf8').split('\n') : [];
    if (lines.length >= 2 && /^\d+$/.test(lines[0] ?? '')) {
      port = lines[0];
    } else if (spawnError) {
      return fail(
        `it could not be spawned: ${spawnError.message} (set CHROME_PATH or pass --chrome)`,
      );
    } else if (ended()) {
      return fail('it exited before writing its DevTools port');
    } else if (Date.now() > deadline) {
      return fail(`no DevTools port in ${START_BOUND_MS / 1000} s`);
    } else {
      await pause(POLL_MS);
    }
  }

  let pageUrl: string | undefined;
  while (pageUrl === undefined) {
    try {
      const signal = AbortSignal.timeout(Math.max(deadline - Date.now(), POLL_MS));
      const targets = (await (
        await fetch(`http://127.0.0.1:${port}/json/list`, { signal })
      ).json()) as {
        type: string;
        webSocketDebuggerUrl: string;
      }[];
      pageUrl = targets.find((target) => target.type === 'page')?.webSocketDebuggerUrl;
    } catch {
      // Not answering yet; the deadline below bounds the wait.
    }
    if (pageUrl !== undefined) {
      break;
    }
    if (ended() || Date.now() > deadline) {
      return fail(`DevTools port ${port} listed no page`);
    }
    await pause(POLL_MS);
  }

  const socket = new WebSocket(pageUrl);
  const opened = await new Promise<boolean>((resolve) => {
    const bound = setTimeout(
      () => {
        resolve(false);
      },
      Math.max(deadline - Date.now(), POLL_MS),
    );
    socket.onopen = () => {
      clearTimeout(bound);
      resolve(true);
    };
    socket.onerror = () => {
      clearTimeout(bound);
      resolve(false);
    };
  });
  if (!opened) {
    socket.close();
    return fail(`no socket to its page on DevTools port ${port}`);
  }

  let next = 0;
  const pending = new Map<number, (message: ProtocolMessage) => void>();
  const listeners = new Map<string, Set<(params: Result) => void>>();
  socket.onmessage = (event: MessageEvent) => {
    const message = JSON.parse(String(event.data)) as ProtocolMessage;
    if (message.id === undefined) {
      if (message.method !== undefined) {
        for (const listener of listeners.get(message.method) ?? []) {
          listener(message.params ?? {});
        }
      }
      return;
    }
    pending.get(message.id)?.(message);
    pending.delete(message.id);
  };
  socket.onclose = () => {
    for (const settle of pending.values()) {
      settle({ error: { message: 'the DevTools socket closed' } });
    }
    pending.clear();
  };

  const send = (method: string, params: Result = {}, boundMs = SEND_BOUND_MS): Promise<Result> =>
    new Promise((resolve, reject) => {
      const id = ++next;
      const bound = setTimeout(() => {
        pending.delete(id);
        reject(new CliError(`${method}: no answer from Chrome in ${boundMs} ms`, 1));
      }, boundMs);
      pending.set(id, (message) => {
        clearTimeout(bound);
        if (message.error) {
          reject(new CliError(`${method}: ${message.error.message}`, 1));
        } else {
          resolve(message.result ?? {});
        }
      });
      socket.send(JSON.stringify({ id, method, params }));
    });

  const evaluate = async <T>(expression: string, boundMs = SEND_BOUND_MS): Promise<T> => {
    const result = (await send(
      'Runtime.evaluate',
      { expression, awaitPromise: true, returnByValue: true },
      boundMs,
    )) as {
      result?: { value?: unknown };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    };
    if (result.exceptionDetails) {
      const details = result.exceptionDetails;
      throw new CliError(
        `page threw: ${details.exception?.description ?? details.text ?? 'an exception'}`.slice(
          0,
          800,
        ),
        1,
      );
    }
    return result.result?.value as T;
  };

  const on = (method: string, listener: (params: Result) => void): (() => void) => {
    const set = listeners.get(method) ?? new Set();
    set.add(listener);
    listeners.set(method, set);
    return () => {
      set.delete(listener);
    };
  };

  const close = onStop(async () => {
    try {
      if (!ended() && socket.readyState === WebSocket.OPEN) {
        await send('Browser.close', {}, GRACEFUL_CLOSE_MS).catch(() => undefined);
        await exitedWithin(exited, GRACEFUL_CLOSE_MS);
      }
    } finally {
      socket.close();
      await stopProcess();
    }
  });

  try {
    const { product } = (await send('Browser.getVersion')) as { product: string };
    // Headless pages are not focused unless told to be; Playwright turned this on, and a
    // focused xterm.js draws its cursor as a filled block.
    await send('Emulation.setFocusEmulationEnabled', { enabled: true });
    await send('Page.enable');
    await send('Runtime.enable');
    return { send, evaluate, on, version: product, close };
  } catch (error) {
    await close();
    throw error;
  }
}
