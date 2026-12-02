/**
 * The transport seam: what the shared GUI driver (`src/backends/chrome/driver.ts`, ported
 * from gui-demo's `backends/chrome/driver.mjs`) asks of whatever runs the page.
 *
 * One driver serves every GUI backend. It sends a handful of DevTools Protocol methods
 * and evaluates expressions in the page, and nothing else, so a backend is only a
 * transport: Chrome's DevTools session answers the methods directly, and the macOS host
 * client translates each into a host command (as gui-demo's `backends/macos/host.mjs`
 * does). `TransportCalls` lists every method the driver and the take send, with the
 * parameters they pass and the result they read, so a transport implements exactly that
 * table and a call outside it does not compile.
 */

/** The window a GUI take films: CSS pixels, device pixels per CSS pixel, colour scheme. */
export interface DemoWindow {
  width: number;
  height: number;
  scale: number;
  theme: 'light' | 'dark';
}

/** A left-button press or release, or a move with no button held. */
export interface MouseButtonEvent {
  type: 'mouseMoved' | 'mousePressed' | 'mouseReleased';
  /** Window CSS pixels. */
  x: number;
  y: number;
  button: 'none' | 'left';
  buttons: 0 | 1;
  clickCount: 0 | 1;
}

/** One turn of the wheel over a point; `deltaY` is CSS pixels, positive downward. */
export interface MouseWheelEvent {
  type: 'mouseWheel';
  x: number;
  y: number;
  deltaX: number;
  deltaY: number;
}

/**
 * One key going down or up on a US keyboard. `rawKeyDown` is a key that types nothing
 * (it has no `text`); `modifiers` is DevTools' bit field, 8 for Shift.
 */
export interface KeyEventParams {
  type: 'keyDown' | 'rawKeyDown' | 'keyUp';
  key: string;
  code: string;
  windowsVirtualKeyCode: number;
  text?: string;
  modifiers?: number;
}

/** Every DevTools method the driver and the take send, with its parameters and result. */
export interface TransportCalls {
  /** Run `source` at the start of every new document, before the page's own scripts. */
  'Page.addScriptToEvaluateOnNewDocument': {
    params: { source: string };
    result: unknown;
  };
  'Page.navigate': { params: { url: string }; result: unknown };
  /** A PNG of the window's content; `data` is base64. Used for a failed take's picture. */
  'Page.captureScreenshot': { params: { format: 'png' }; result: { data: string } };
  'Input.dispatchMouseEvent': { params: MouseButtonEvent | MouseWheelEvent; result: unknown };
  'Input.dispatchKeyEvent': { params: KeyEventParams; result: unknown };
}

export type TransportMethod = keyof TransportCalls;

/**
 * What the driver speaks to. Every call is bounded: a transport that does not answer in
 * `boundMs` (its own default when unset) rejects, so a hung engine fails the take rather
 * than holding it.
 */
export interface Transport {
  send<M extends TransportMethod>(
    method: M,
    params: TransportCalls[M]['params'],
    boundMs?: number,
  ): Promise<TransportCalls[M]['result']>;
  /**
   * Evaluate `expression` in the page, awaiting a promise, and return its value as JSON
   * carries it. A page exception rejects with its message.
   */
  evaluate<T>(expression: string, boundMs?: number): Promise<T>;
}

/** A transport a take opens and owns: the engine it runs, its window, and a way to close it. */
export interface Session extends Transport {
  /** The engine's own name for itself, for the receipt: `HeadlessChrome/152…`, `WKWebView …`. */
  readonly version: string;
  readonly window: DemoWindow;
  /** Stop the engine and remove anything it wrote outside the take; safe to call twice. */
  close(): Promise<void>;
}
