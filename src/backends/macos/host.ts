/**
 * The macOS backend's transport: vidtk's Swift host (`macos-host/`, built on first use by
 * `build.ts`), a window holding a WKWebView, driven over its line protocol
 * (docs/macos-host.md). It moves no real pointer, needs no permission, and never takes
 * focus from whatever the person is doing: input is NSEvents the host hands its own web
 * view and window, and its cameras film only its own window.
 *
 * It answers the same `send` and `evaluate` Chrome's DevTools session does, for the
 * DevTools methods the shared driver calls (`translate`), so one driver serves both
 * backends and the backend is only the transport.
 *
 * Ported from Metabrowser's gui-demo (`explorations/gui-demo/backends/macos/host.mjs`),
 * with zod for every line the host writes.
 */

import type { ChildProcess } from 'node:child_process';
import { spawn } from '../../core/commands.js';
import { onStop } from '../../gui/lifecycle.js';
import readline from 'node:readline';
import { z } from 'zod';
import type { TakeProcesses } from './tcc.js';
import type {
  DemoWindow,
  KeyEventParams,
  MouseButtonEvent,
  MouseWheelEvent,
  Session,
  TransportCalls,
  TransportMethod,
} from '../transport.js';

/**
 * The bound on one command. A snapshot of a 2× 1200x820 window returned in 15 to 96 ms in
 * gui-demo's runs at a load average of 40 on 10 cores, and a first navigation took under
 * 2 s; a command with no answer in this long is a hang.
 */
export const HOST_BOUND_MS = 15_000;
/** How long the host has to show its window and say it is ready, a cold launch included. */
export const READY_BOUND_MS = 30_000;
/** The bound on stopping a camera, which waits for every frame it filmed to be written. */
export const STOP_BOUND_MS = 60_000;
/** How long the host has to exit after its input closes, before it is killed. */
const EXIT_WAIT_MS = 5_000;
/** The end of the host's stderr kept to explain an exit. */
const STDERR_TAIL_CHARS = 3_000;

/**
 * System settings the host's frames would otherwise take from whichever Mac films them,
 * pinned for the host's process alone as argument-domain defaults, so a video comes out
 * the same on any machine: the blue accent and the coloured traffic lights macOS ships
 * with, where a Mac set to Graphite draws them grey.
 */
export const PINNED_DEFAULTS: readonly string[] = [
  '-AppleAccentColor',
  '4',
  '-AppleAquaColorVariant',
  '1',
];

/**
 * The Mac virtual key code of each key the driver presses, by its DevTools `code`, and what
 * the key types with no modifier held (Carbon's kVK_ constants, HIToolbox/Events.h).
 */
export const MAC_KEYS: Readonly<Record<string, readonly [code: number, types: string]>> = {
  KeyA: [0x00, 'a'],
  KeyS: [0x01, 's'],
  KeyD: [0x02, 'd'],
  KeyF: [0x03, 'f'],
  KeyH: [0x04, 'h'],
  KeyG: [0x05, 'g'],
  KeyZ: [0x06, 'z'],
  KeyX: [0x07, 'x'],
  KeyC: [0x08, 'c'],
  KeyV: [0x09, 'v'],
  KeyB: [0x0b, 'b'],
  KeyQ: [0x0c, 'q'],
  KeyW: [0x0d, 'w'],
  KeyE: [0x0e, 'e'],
  KeyR: [0x0f, 'r'],
  KeyY: [0x10, 'y'],
  KeyT: [0x11, 't'],
  Digit1: [0x12, '1'],
  Digit2: [0x13, '2'],
  Digit3: [0x14, '3'],
  Digit4: [0x15, '4'],
  Digit6: [0x16, '6'],
  Digit5: [0x17, '5'],
  Equal: [0x18, '='],
  Digit9: [0x19, '9'],
  Digit7: [0x1a, '7'],
  Minus: [0x1b, '-'],
  Digit8: [0x1c, '8'],
  Digit0: [0x1d, '0'],
  BracketRight: [0x1e, ']'],
  KeyO: [0x1f, 'o'],
  KeyU: [0x20, 'u'],
  BracketLeft: [0x21, '['],
  KeyI: [0x22, 'i'],
  KeyP: [0x23, 'p'],
  Enter: [0x24, '\r'],
  KeyL: [0x25, 'l'],
  KeyJ: [0x26, 'j'],
  Quote: [0x27, "'"],
  KeyK: [0x28, 'k'],
  Semicolon: [0x29, ';'],
  Backslash: [0x2a, '\\'],
  Comma: [0x2b, ','],
  Slash: [0x2c, '/'],
  KeyN: [0x2d, 'n'],
  KeyM: [0x2e, 'm'],
  Period: [0x2f, '.'],
  Tab: [0x30, '\t'],
  Space: [0x31, ' '],
  Backquote: [0x32, '`'],
  Escape: [0x35, '\u001b'],
  ShiftLeft: [0x38, ''],
  // AppKit's function-key characters: NSLeftArrowFunctionKey (U+F702) and its neighbours.
  ArrowLeft: [0x7b, ''],
  ArrowRight: [0x7c, ''],
  ArrowDown: [0x7d, ''],
  ArrowUp: [0x7e, ''],
};

/** DevTools' modifier bits, and the host's name for each. */
const MODIFIER_BITS: readonly (readonly [bit: number, name: HostModifier])[] = [
  [1, 'option'],
  [2, 'control'],
  [4, 'command'],
  [8, 'shift'],
];
export type HostModifier = 'shift' | 'control' | 'option' | 'command';

/** The host's names for DevTools' `modifiers` bit field. */
export function modifierNames(bits = 0): HostModifier[] {
  return MODIFIER_BITS.filter(([bit]) => (bits & bit) !== 0).map(([, name]) => name);
}

/** One command, as the host reads it (docs/macos-host.md), less its `id`. */
export type HostCommand =
  | { op: 'addScript'; source: string }
  | { op: 'navigate'; url: string }
  | { op: 'eval'; expression: string }
  | { op: 'screenshot' }
  | { op: 'mouse'; type: 'moved' | 'down' | 'up'; x: number; y: number }
  | { op: 'wheel'; x: number; y: number; deltaX: number; deltaY: number }
  | {
      op: 'key';
      type: 'down' | 'up';
      keyCode: number;
      characters: string;
      ignoring: string;
      modifiers: HostModifier[];
    }
  | { op: 'state' }
  | { op: 'film'; dir: string; format: 'jpeg' | 'png'; quality: number; fps: number }
  | { op: 'stopFilm' }
  | {
      op: 'capture';
      dir: string;
      format: 'jpeg' | 'png';
      quality: number;
      fps: number;
      frame: boolean;
    }
  | { op: 'stopCapture' };

const MOUSE_TYPES = { mouseMoved: 'moved', mousePressed: 'down', mouseReleased: 'up' } as const;

function mouseCommand(p: MouseButtonEvent | MouseWheelEvent): HostCommand {
  if (p.type === 'mouseWheel') {
    return { op: 'wheel', x: p.x, y: p.y, deltaX: p.deltaX, deltaY: p.deltaY };
  }
  return { op: 'mouse', type: MOUSE_TYPES[p.type], x: p.x, y: p.y };
}

function keyCommand(p: KeyEventParams): HostCommand {
  const key = MAC_KEYS[p.code];
  if (key === undefined) {
    throw new Error(`the macOS host has no key code for ${p.code}`);
  }
  return {
    op: 'key',
    type: p.type === 'keyUp' ? 'up' : 'down',
    keyCode: key[0],
    characters: p.text ?? (p.key.length === 1 ? p.key : key[1]),
    ignoring: key[1],
    modifiers: modifierNames(p.modifiers),
  };
}

/** The host command for each DevTools method the driver and the take send. */
const TRANSLATE: {
  [M in TransportMethod]: (params: TransportCalls[M]['params']) => HostCommand;
} = {
  'Page.addScriptToEvaluateOnNewDocument': (p) => ({ op: 'addScript', source: p.source }),
  'Page.navigate': (p) => ({ op: 'navigate', url: p.url }),
  'Page.captureScreenshot': () => ({ op: 'screenshot' }),
  'Input.dispatchMouseEvent': mouseCommand,
  'Input.dispatchKeyEvent': keyCommand,
};

/** The host command a DevTools call becomes. */
export function translate<M extends TransportMethod>(
  method: M,
  params: TransportCalls[M]['params'],
): HostCommand {
  const translator = TRANSLATE[method] as
    ((p: TransportCalls[M]['params']) => HostCommand) | undefined;
  if (translator === undefined) {
    throw new Error(`the macOS host has no ${method}`);
  }
  return translator(params);
}

// What the host writes, one JSON object a line.

const Ready = z.object({
  event: z.literal('ready'),
  engine: z.object({
    name: z.string(),
    webkit_bundle_version: z.string(),
    macos: z.string(),
    occlusion_detection_disabled: z.boolean(),
  }),
  /**
   * The window's backing scale: the device pixels a point the display draws it at, which
   * the cameras film at before they resample each frame to the take's scale.
   */
  backing_scale: z.number().positive(),
  pid: z.number().int(),
  content: z.object({ width: z.number(), height: z.number() }),
  title_bar_points: z.number().nonnegative(),
});
export type HostReady = z.infer<typeof Ready>;

const Reply = z.discriminatedUnion('ok', [
  z.object({ id: z.number().int(), ok: z.literal(true), value: z.unknown() }),
  z.object({ id: z.number().int().nullable(), ok: z.literal(false), error: z.string() }),
]);

const Frame = z.object({
  index: z.number().int().nonnegative(),
  /** When the frame was drawn (window camera) or its snapshot returned, epoch ms. */
  wall_ms: z.number(),
  file: z.string().regex(/^\d{6}\.(jpg|png)$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const Started = z.object({
  /** The frames' size and scale, as the command asked. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  scale: z.number().positive(),
  /** The scale the window was filmed at, before resampling. */
  backing_scale: z.number().positive(),
  title_bar_points: z.number().nonnegative(),
});
export type CaptureStarted = z.infer<typeof Started>;

const TitleBar = z.union([
  z.object({
    wall_ms: z.number(),
    file: z.string().regex(/^title-\d{3}\.png$/),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
  }),
  z.object({ error: z.string() }),
]);

const Captured = z.object({
  frames: z.array(Frame),
  /** Complete frames ScreenCaptureKit delivered, repeats included. */
  delivered: z.number().int().nonnegative(),
  /** Frames whose pixels equalled the frame before's, counted and not written. */
  repeats: z.number().int().nonnegative(),
  /** Samples that carried no new frame. */
  idle: z.number().int().nonnegative(),
  largest_gap_ms: z.number().nonnegative(),
  title_bars: z.array(TitleBar),
  errors: z.array(z.string()),
});
export type CaptureResult = z.infer<typeof Captured>;

const Filmed = z.object({
  frames: z.array(Frame.extend({ requested_ms: z.number() })),
  snapshots: z.number().int().nonnegative(),
  errors: z.array(z.string()),
  /** Why the film loop stopped early: a snapshot that failed. */
  error: z.string().nullable(),
  latency_ms: z.object({ min: z.number(), median: z.number(), max: z.number() }),
});
export type FilmResult = z.infer<typeof Filmed>;

const State = z.object({
  app_active: z.boolean(),
  /** Real input events the window dropped so they never reached the take. */
  dropped: z.number().int().nonnegative(),
  first_responder: z.string(),
  occlusion_visible: z.boolean(),
  /** The web view's web content process; 0 when none has started. */
  web_process_pid: z.number().int().nonnegative(),
});
export type HostState = z.infer<typeof State>;

const Nothing = z.null();
const Evaluated = z.string().nullable();
const Screenshot = z.string();

export interface FilmOptions {
  dir: string;
  /** The scale frames are written at, resampled from the window's backing scale. */
  scale: number;
  format: 'jpeg' | 'png';
  quality: number;
  fps: number;
}

/** The host's session: the transport, and the host's own commands. */
export interface HostSession extends Session {
  readonly ready: HostReady;
  /** Start the snapshot camera. */
  film(options: FilmOptions): Promise<void>;
  stopFilm(): Promise<FilmResult>;
  /** Start the window camera; `frame` also writes title-bar stills. */
  capture(options: FilmOptions & { frame: boolean }): Promise<CaptureStarted>;
  stopCapture(): Promise<CaptureResult>;
  state(): Promise<HostState>;
  /** The processes the session ran: the host, and each web content process a state named. */
  processes(): TakeProcesses;
}

/** Start the host binary at `binary` with a window for `window`, and speak its protocol. */
export async function connectHost(
  binary: string,
  { window }: { window: DemoWindow },
): Promise<HostSession> {
  const child: ChildProcess = spawn(
    binary,
    [`${window.width}x${window.height}`, window.theme, ...PINNED_DEFAULTS],
    { stdio: ['pipe', 'pipe', 'pipe'] },
  );
  // Cover the startup interval before the caller can register the returned session.
  const close = onStop(async () => {
    // A host that never started has no pid, and one that exited has nothing to stop.
    if (child.pid === undefined || child.exitCode !== null || child.signalCode !== null) {
      return;
    }
    const gone = new Promise((resolve) => child.once('exit', resolve));
    child.stdin?.end();
    const late = setTimeout(() => child.kill('SIGKILL'), EXIT_WAIT_MS);
    await gone;
    clearTimeout(late);
  });
  let stderr = '';
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = (stderr + chunk.toString('utf8')).slice(-STDERR_TAIL_CHARS);
  });
  let nextId = 0;
  const pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (error: Error) => void }
  >();
  let onReady: (ready: HostReady) => void = () => undefined;
  let notReady: (error: Error) => void = () => undefined;
  const readyEvent = new Promise<HostReady>((resolve, reject) => {
    onReady = resolve;
    notReady = reject;
  });
  /** Why the host takes no more commands, once it does not. */
  let broken: Error | null = null;
  /**
   * Fail the ready event and every command waiting, and refuse the commands after them, so
   * the take fails through its usual stop path rather than an uncaught error or a bound.
   */
  const fail = (error: Error): void => {
    if (broken !== null) {
      return;
    }
    broken = error;
    notReady(error);
    for (const { reject } of pending.values()) {
      reject(error);
    }
    pending.clear();
  };
  const readyTimer = setTimeout(() => {
    fail(new Error(`the macOS host was not ready in ${READY_BOUND_MS} ms`));
  }, READY_BOUND_MS);
  readyEvent.then(
    () => {
      clearTimeout(readyTimer);
    },
    () => {
      clearTimeout(readyTimer);
    },
  );
  // A binary that cannot start (ENOENT), and a write to a host that stopped reading
  // (EPIPE), arrive as `error` events, which with no listener end this process.
  child.on('error', (error) => {
    fail(new Error(`the macOS host failed: ${error.message}`, { cause: error }));
  });
  child.stdin?.on('error', (error) => {
    fail(new Error(`the macOS host's input failed: ${error.message}`, { cause: error }));
  });
  child.on('exit', (code, signal) => {
    const said = stderr.trim();
    fail(new Error(`the macOS host exited (${code ?? signal})${said ? `: ${said}` : ''}`));
  });
  readline.createInterface({ input: child.stdout! }).on('line', (line) => {
    let message: unknown;
    try {
      message = JSON.parse(line);
    } catch {
      // A framework's own line on stdout, not the protocol's.
      return;
    }
    const ready = Ready.safeParse(message);
    if (ready.success) {
      onReady(ready.data);
      return;
    }
    const reply = Reply.safeParse(message);
    if (!reply.success) {
      fail(
        new Error(`the macOS host wrote a line the protocol does not have: ${line.slice(0, 200)}`),
      );
      return;
    }
    const answer = reply.data;
    if (answer.id === null) {
      // An error the host could not tie to a command: a line whose id it could not read.
      // The command that sent it would wait out its bound.
      if (!answer.ok) {
        fail(new Error(`the macOS host could not read a command: ${answer.error}`));
      }
      return;
    }
    const waiting = pending.get(answer.id);
    if (waiting !== undefined) {
      pending.delete(answer.id);
      if (answer.ok) {
        waiting.resolve(answer.value);
      } else {
        waiting.reject(new Error(answer.error));
      }
    }
  });

  /** Send `command`, and parse its reply's value with `schema`. */
  const run = <T>(
    command: HostCommand,
    schema: z.ZodType<T>,
    boundMs = HOST_BOUND_MS,
  ): Promise<T> => {
    if (broken !== null) {
      return Promise.reject(broken);
    }
    const id = ++nextId;
    return new Promise<T>((resolve, reject) => {
      const bound = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${command.op}: no answer from the macOS host in ${boundMs} ms`));
      }, boundMs);
      pending.set(id, {
        resolve: (value) => {
          clearTimeout(bound);
          const parsed = schema.safeParse(value);
          if (parsed.success) {
            resolve(parsed.data);
          } else {
            // JSON.stringify gives undefined for undefined, which its type leaves out.
            const shown = (JSON.stringify(value) as string | undefined) ?? 'nothing';
            reject(new Error(`${command.op}: the macOS host answered ${shown.slice(0, 200)}`));
          }
        },
        reject: (error) => {
          clearTimeout(bound);
          reject(error);
        },
      });
      child.stdin?.write(`${JSON.stringify({ id, ...command })}\n`);
    });
  };

  let ready: HostReady;
  try {
    ready = await readyEvent;
    if (ready.content.width !== window.width || ready.content.height !== window.height) {
      throw new Error(
        `the macOS host reported a ${ready.content.width}x${ready.content.height} content viewport; requested ${window.width}x${window.height}`,
      );
    }
  } catch (error) {
    await close();
    throw error;
  }
  const pids = new Set([ready.pid]);
  return {
    ready,
    version: `WKWebView ${ready.engine.webkit_bundle_version} on macOS ${ready.engine.macos}`,
    window,
    async send<M extends TransportMethod>(
      method: M,
      params: TransportCalls[M]['params'],
      boundMs?: number,
    ): Promise<TransportCalls[M]['result']> {
      const command = translate(method, params);
      if (command.op === 'screenshot') {
        return { data: await run(command, Screenshot, boundMs) };
      }
      return run(command, Nothing, boundMs);
    },
    async evaluate<T>(expression: string, boundMs?: number): Promise<T> {
      const text = await run({ op: 'eval', expression }, Evaluated, boundMs);
      return (text === null ? undefined : JSON.parse(text)) as T;
    },
    close,
    film: async (options) => {
      await run({ op: 'film', ...options }, Nothing);
    },
    stopFilm: () => run({ op: 'stopFilm' }, Filmed, STOP_BOUND_MS),
    capture: (options) => run({ op: 'capture', ...options }, Started),
    stopCapture: () => run({ op: 'stopCapture' }, Captured, STOP_BOUND_MS),
    state: async () => {
      const state = await run({ op: 'state' }, State);
      if (state.web_process_pid > 0) {
        pids.add(state.web_process_pid);
      }
      return state;
    },
    processes: () => ({ pids: [...pids], paths: [binary] }),
  };
}
