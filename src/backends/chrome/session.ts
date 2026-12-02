/**
 * The Chrome backend's session: one headless Chrome (src/render/chrome.ts) with a page of
 * the take's window size, scale, and colour scheme, as the shared driver's transport.
 *
 * Ported from gui-demo's `backends/chrome/browser.mjs`. A Chrome camera needs two things the
 * transport seam leaves out, Chrome's events and its other protocol methods, so a Chrome
 * session also has `on` and `call`; only the Chrome cameras use them.
 */

import { CliError } from '../../core/errors.js';
import { type ChromePage, findChrome, launchChrome } from '../../render/chrome.js';
import type { DemoWindow, Session, TransportCalls, TransportMethod } from '../transport.js';

/** A Chrome page as a transport, with the events and methods only Chrome's cameras use. */
export interface ChromeSession extends Session {
  /** Any DevTools method, with its parameters and result as Chrome sends them. */
  call(method: string, params?: Record<string, unknown>, boundMs?: number): Promise<unknown>;
  /** Listen to one DevTools event until the returned function is called. */
  on(method: string, listener: (params: Record<string, unknown>) => void): () => void;
}

export interface ChromeOpenOptions {
  window: DemoWindow;
  /** Chrome to launch; else CHROME_PATH, then the usual install places. */
  executable?: string;
  /** Flags after the capture flags, such as a camera's. */
  args?: readonly string[];
  /**
   * Leave Chrome's own device scale at 1 and only emulate the window's. The screencast needs
   * Chrome's own scale: with scale 2 only emulated, gui-demo's screenshots were 2400x1640
   * and its screencast frames 1200x820. The stepping camera needs it emulated: with
   * Chrome's own scale at 2 under paused virtual time, animation frames stopped and the
   * second screenshot never came back.
   */
  emulateScale?: boolean;
}

/** The Chrome to launch, or a `CliError` that says how to name one. */
export function chromeExecutable(explicit?: string): string {
  const found = findChrome(explicit);
  if (found === undefined) {
    throw new CliError(
      'no Chrome found: install Google Chrome or Chromium, set CHROME_PATH, or pass --chrome',
    );
  }
  return found;
}

/** Wrap an open page as a session of `window`. */
function asSession(page: ChromePage, window: DemoWindow): ChromeSession {
  return {
    window,
    version: page.version,
    send<M extends TransportMethod>(
      method: M,
      params: TransportCalls[M]['params'],
      boundMs?: number,
    ): Promise<TransportCalls[M]['result']> {
      return page.send(method, params as unknown as Record<string, unknown>, boundMs);
    },
    evaluate: (expression, boundMs) => page.evaluate(expression, boundMs),
    call: (method, params, boundMs) => page.send(method, params, boundMs),
    on: (method, listener) => page.on(method, listener),
    close: () => page.close(),
  };
}

/** Start Chrome with one page that is exactly `window`, in its colour scheme. */
export async function openChromeSession(options: ChromeOpenOptions): Promise<ChromeSession> {
  const { window } = options;
  const page = await launchChrome(chromeExecutable(options.executable), [
    `--window-size=${window.width},${window.height}`,
    // A later copy of a flag wins, so this comes after the capture flags.
    ...(options.emulateScale === true ? [] : [`--force-device-scale-factor=${window.scale}`]),
    ...(options.args ?? []),
  ]);
  try {
    // A headless window's size includes its hidden toolbar: asked for 1200x820, gui-demo's
    // page was 1200x733. The override makes the page itself the size asked for.
    await page.send('Emulation.setDeviceMetricsOverride', {
      width: window.width,
      height: window.height,
      deviceScaleFactor: window.scale,
      mobile: false,
    });
    await page.send('Emulation.setEmulatedMedia', {
      features: [{ name: 'prefers-color-scheme', value: window.theme }],
    });
    return asSession(page, window);
  } catch (error) {
    await page.close();
    throw error;
  }
}
