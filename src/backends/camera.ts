/**
 * The camera seam: how a GUI backend films its window, and the backend seam that opens
 * one.
 *
 * A camera films the window's content with no cursor drawn. It starts once the page is
 * ready and the clocks are measured, and stops after the take's tail; in between it
 * writes numbered frames into the take's `frames/` directory, and `stop` returns each
 * frame's file and when it was drawn. The take puts those times on the track's clock
 * (`src/core/track.ts`), so everything after the take (stage, render, verify) is the
 * same whichever camera filmed it.
 *
 * Ported from gui-demo's camera typedef (`backends/chrome/camera-screencast.mjs`) and its
 * use in `take.mjs`. A camera that is not real-time (the stepping camera) owns the page's
 * clock: it replaces the driver's `Clock` when it starts, and the driver then paces input
 * by the frames it grants instead of by the machine's time.
 */

import type { DemoWindow, Session } from './transport.js';

/** The GUI backends: headless Chrome, and a WebKit view in the native macOS host. */
export const GUI_BACKENDS = ['chrome', 'macos'] as const;
export type GuiBackendName = (typeof GUI_BACKENDS)[number];

/**
 * The camera names a scenario may choose (`video.camera.name`). `auto` is the backend's
 * default: Chrome's screencast, or the macOS window camera.
 */
export const CAMERA_NAMES = [
  'auto',
  'none',
  'screencast',
  'stepped',
  'window',
  'snapshot',
] as const;
export type CameraName = (typeof CAMERA_NAMES)[number];

/** The camera a take films with and its parameters, as the settings resolve them. */
export interface CameraSpec {
  name: CameraName;
  /** The frames' encoding: JPEG at `quality`, or lossless PNG. */
  format: 'jpeg' | 'png';
  /** JPEG quality, 0–100; ignored for PNG. */
  quality: number;
  /** The cadence a camera that keeps one is asked for, frames a second. */
  fps: number;
  /** macOS window camera: also film the window's own title bar. */
  frame: boolean;
  /** Stepping camera: start Chrome with animations kept on the main thread. */
  main_thread_animations: boolean;
}

/**
 * The clock input is paced on, and the page clock a dispatch is logged at. `now` and
 * `sleepUntil` are milliseconds on the clock's own scale; `until` lets time pass until a
 * page promise settles; `pageNow` is the page clock, in epoch milliseconds, at this
 * instant.
 */
export interface Clock {
  now(): number;
  sleepUntil(ms: number): Promise<void>;
  /** Start a page wait with a transport bound in wall-clock milliseconds. */
  until<T>(start: (transportBoundMs: number) => Promise<T>, pageBoundMs: number): Promise<T>;
  pageNow(): number;
}

/** What a camera may ask of the driver: the page helper, and to take over its clock. */
export interface ClockOwner {
  clock: Clock;
  /** Call the page helper (`window.__vidtk.<call>`) and return its value. */
  helper<T>(call: string, boundMs?: number): Promise<T>;
}

/** One captured frame, as a camera leaves it under the take's `frames/` directory. */
export interface CapturedFrame {
  /** Its place in the order the camera made frames, from 0. */
  index: number;
  /**
   * When the engine drew it and when it reached this process, epoch milliseconds, on the
   * wall clock unless the capture says `clock: 'page'`.
   */
  wall_ms: number;
  received_ms: number;
  /** Its file name inside `frames/`. */
  file: string;
  bytes: number;
  /** The file's SHA-256, where the camera hashed it. */
  sha256?: string;
  /**
   * Its decoded pixels' hash. A camera need not set it: the shared take hashes every
   * camera's frames after it stops (`pruneRepeatedFrames`, src/core/frames.ts), since
   * JPEG frames that differ in bytes can decode alike. A camera may drop a frame whose
   * bytes repeat the one before.
   */
  picture?: string;
}

/** What a camera returns when it stops. */
export interface Capture {
  frames: CapturedFrame[];
  /** The frames' size in device pixels. */
  width: number;
  height: number;
  /** `page` when the frame times are already on the page's clock (a stepping camera). */
  clock?: 'page';
  /** Numbers the receipt records about how the camera ran. */
  stats?: Record<string, number>;
  /**
   * The window's title bar, from a camera that films it: its height in CSS pixels, and
   * its stills (under `frames/`), each from when it was drawn, on the frames' clock.
   */
  windowFrame?: { top: number; titleBars: { wall_ms: number; file: string }[] };
}

export interface Camera<S extends Session = Session> {
  /** The camera's full name for the receipt, such as `screencast-jpeg-q90`. */
  readonly name: string;
  readonly backend: GuiBackendName;
  /** False for a camera that owns the clock and replaces the driver's when it starts. */
  readonly realTime: boolean;
  /** Flags Chrome must start with for this camera (Chrome cameras only). */
  readonly chromeArgs?: readonly string[];
  start(session: S, framesDir: string, driver: ClockOwner): Promise<void>;
  stop(): Promise<Capture>;
}

/** How a take opens a backend's engine. */
export interface OpenOptions<S extends Session> {
  window: DemoWindow;
  /** The camera that will film it, whose launch needs (flags, scale) the engine honours. */
  camera: Camera<S> | null;
  /** The engine to run when the user named one (`--chrome <path>`); else the backend's own. */
  executable?: string;
  /**
   * Progress of a slow open, such as the macOS host's first-use build, one line at a
   * time; the CLI shows it on stderr. A backend that opens quickly need not call it.
   */
  onProgress?: (message: string) => void;
}

/** When a take's engine ran, epoch milliseconds: from just before it opened to after it closed. */
export interface TakeSpan {
  start_ms: number;
  end_ms: number;
}

/** What a backend's audit of a whole take found: facts for the receipt, and failures. */
export interface TakeAudit {
  record: Record<string, unknown>;
  failures: string[];
}

/**
 * A GUI backend: what the shared take needs to film on it. `src/backends/registry.ts`
 * registers one for each `video.backend` value other than `terminal`.
 */
export interface GuiBackend<S extends Session = Session> {
  readonly name: GuiBackendName;
  /** Start the engine with a page of the window's size, scale, and theme. */
  open(options: OpenOptions<S>): Promise<S>;
  /**
   * The camera `spec` names on this backend, `auto` resolved to the backend's default, or
   * null for `none`. A camera of another backend is a `CliError` that says which to use.
   */
  camera(spec: CameraSpec): Camera<S> | null;
  /** Facts the receipt records after the take, such as input the host kept out. */
  after?(session: S): Promise<Record<string, unknown> | null>;
  /**
   * A check of the whole take once its engine has exited, over the span it ran; each
   * failure fails the take. The macOS backend checks that no process of the take asked
   * macOS for a privacy permission (`macos/tcc.ts`).
   */
  audit?(session: S, span: TakeSpan): Promise<TakeAudit>;
}
