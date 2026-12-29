/**
 * Every value a user can set: terminal appearance, pacing, capture, and each delivery.
 *
 * `DEFAULTS` holds each default once, keyed by the setting's path, with the reason or
 * measurement beside it. The schema below reads its defaults from there, the scenario
 * schema extends it, and `docs/guide/encoding.md` lists every path with its default
 * (`tests/encoding-guide.test.ts` pins that table to this object).
 *
 * A value resolves in this order: a command-line flag (`--set <path>=<value>`, or a named
 * flag such as `--fps`), then the scenario or settings file, then the channel profile the
 * flags or the file name (src/core/channels.ts), then `DEFAULTS`. `resolveSettings`
 * reports which of the four each value came from.
 */

import { z } from 'zod';
import { CAMERA_NAMES, type CameraName, GUI_BACKENDS } from '../backends/camera.js';
import { CAPTION_SECONDS } from './composition.js';
import {
  BADGE_POSITIONS,
  BADGE_SIZES,
  CALLOUT_POSITIONS,
  CALLOUT_SIZES,
  CALLOUT_SURFACES,
  DEFAULT_BADGE_POSITION,
  DEFAULT_BADGE_SIZE,
  DEFAULT_CALLOUT_FADE,
  DEFAULT_CALLOUT_POSITION,
  DEFAULT_CALLOUT_RADIUS,
  DEFAULT_CALLOUT_SIZE,
  DEFAULT_CALLOUT_SURFACE,
  DEFAULT_TITLE_BAR_MARK_HEIGHT,
  LOOK,
  STAGE_BACKDROPS,
  STAGE_STYLES,
  type StageBackdrop,
  type StageStyle,
} from './overlays.js';
import { DEFAULT_POINTER } from './pointer.js';
import { CHANNEL_NAMES, CHANNELS, type ChannelName, isChannelName } from './channels.js';
import { CliError } from './errors.js';
import { DELIVERY_NAMES, type DeliveryName } from './profiles.js';
import { parseYaml, yamlHasComment } from './yaml.js';
import { DEFAULT_PROFILE } from './typing.js';

/** The stage's dark theme: ANSI colours 0–15, chosen for contrast on its background. */
const THEME = {
  foreground: '#d7dce6',
  background: '#0f1420',
  palette: [
    '#1b2130',
    '#ff6b6b',
    '#7ee787',
    '#f2cc60',
    '#79c0ff',
    '#d2a8ff',
    '#56d4dd',
    '#c9d1d9',
    '#6e7681',
    '#ffa198',
    '#a5f3a0',
    '#f8e3a1',
    '#a5d6ff',
    '#e2c5ff',
    '#9ff0f5',
    '#ffffff',
  ],
};

/** What films a take: asciinema's PTY, headless Chrome, or a WebKit view in the macOS host. */
export const BACKENDS = ['terminal', ...GUI_BACKENDS] as const;
export type Backend = (typeof BACKENDS)[number];
export const THEMES = ['light', 'dark'] as const;
export type Theme = (typeof THEMES)[number];
export const FRAME_FORMATS = ['jpeg', 'png'] as const;
export type FrameFormat = (typeof FRAME_FORMATS)[number];

/** An exact string the hygiene check lets pass, and the reason a reviewer reads. */
export interface Allowance {
  text: string;
  reason: string;
}

/** Bytes: camo's limit on a proxied README image, above which GitHub shows it broken. */
const README_BUDGET = 5 * 1024 ** 2;

export const DEFAULTS = {
  /**
   * A channel profile (`vidtk channels`): the values for one place a video is shown,
   * applied under the file's and the flags'. null applies none.
   */
  channel: null as ChannelName | null,
  /** What `make` delivers; `--gif`, `--webp`, `--webm`, and `--still` add to it. */
  deliveries: ['web'] as DeliveryName[],
  /** What `make` and `deliver` check a video against, as a channel states it; null checks nothing. */
  limits: {
    /** Seconds the video may run. */
    max_seconds: null as number | null,
    /** Width over height, as [narrowest, widest]. */
    aspect: null as [number, number] | null,
    /** Pixels a delivery may be wide. */
    max_width: null as number | null,
    /** Pixels a delivery may be high. */
    max_height: null as number | null,
  },
  terminal: {
    cols: 100,
    rows: 30,
    /** CSS pixels; snapped so a cell is whole device pixels. */
    font_size: 22,
    /** Fetched and verified by `vidtk fonts`; any other family must be installed. */
    font_family: 'Planetaire Mono Text',
    /** Keeps full-block glyphs (bar charts) from merging row into row. */
    line_height: 1.1,
    theme: THEME,
  },
  /** The page a GUI take films; its scale is `video.scale`. */
  window: {
    /** CSS pixels: room for a desktop app's layout, and still legible at half size in a README. */
    width: 1200,
    height: 820,
    /** The colour scheme the page is told the viewer prefers. */
    theme: 'light' as Theme,
  },
  /** The macOS backend's native window host. */
  macos: {
    /**
     * An app's own host executable, which speaks vidtk's host protocol (docs/macos-host.md);
     * null builds and runs vidtk's generic host. A relative path is the scenario's directory's.
     */
    host: null as string | null,
  },
  typing: {
    /** Fitted to fast typists; see src/core/typing.ts. */
    wpm: DEFAULT_PROFILE.wpm,
    seed: 1,
    /** Log-normal sigma of each key interval: 0 types like a metronome. */
    jitter: DEFAULT_PROFILE.sigma,
  },
  /** The pointer of a GUI take; the model is in src/core/pointer.ts. */
  pointer: {
    seed: 1,
    /** Seconds a move takes before distance counts. */
    fitts_a: DEFAULT_POINTER.fittsA,
    /** Seconds per bit of Fitts difficulty: inside the 0.1–0.2 s that studies of the mouse report. */
    fitts_b: DEFAULT_POINTER.fittsB,
    /** Log-normal spread of a move's duration: 0 makes every equal move take equal time. */
    jitter: DEFAULT_POINTER.sigma,
    /** Typical bow of a path to one side, as a fraction of its length. */
    bow: DEFAULT_POINTER.bowSigma,
    /** Where the pointer rests as a take starts, as fractions of the window: right of a sidebar. */
    start: [0.6, 0.45] as [number, number],
  },
  /** Seconds before the first step: a terminal take's prompt, a GUI take's first page. */
  lead_in: 0.6,
  /** Seconds each step holds after its prompt returns or its wait resolves, unless it sets `hold`. */
  hold: 1.5,
  /** Seconds the take records after the last step. */
  tail: 2,
  video: {
    /** `terminal` for a scenario that says nothing, so every terminal scenario keeps working. */
    backend: 'terminal' as Backend,
    /** The camera of a GUI take (src/backends/camera.ts). */
    camera: {
      /** `auto` is the backend's own: Chrome's screencast, or the macOS window camera. */
      name: 'auto' as CameraName,
      /** JPEG keeps a take's frames small; PNG is exact and several times larger. */
      format: 'jpeg' as FrameFormat,
      /** gui-demo's takes used 90; text edges showed no visible ringing at 2×. */
      quality: 90,
      /** The cadence a camera that keeps one is asked for: a 60 Hz display's. */
      fps: 60,
      /** macOS window camera only: also film the window's title bar. */
      frame: false,
      /** Stepping camera only: keep animations on Chrome's main thread, under virtual time. */
      main_thread_animations: false,
    },
    /** Draw the margin, chapter, title, key badges, and captions around a GUI window. */
    overlays: true,
    /** Capture rate; 60 shows each keystroke of 220 WPM typing (about 55 ms apart). */
    fps: 60,
    /** Device pixels per CSS pixel; 2 survives 4:2:0 chroma and halves cleanly to 1×. */
    scale: 2,
    /** CSS pixels of background around the window. */
    margin: 32,
    /** Seconds the last frame is held after the cast ends, before a player loops. */
    hold_end: 2,
    web: {
      /** Frames per second; null keeps the capture rate. */
      fps: null as number | null,
      /** Device pixels per CSS pixel; null keeps the capture scale. */
      scale: null as number | null,
      /** 16 showed no visible loss on glyph edges at 2×; each +6 roughly halves the size. */
      crf: 16,
      preset: 'slow' as Preset,
      /** `animation` suits flat colour and sharp edges, as terminal frames are. */
      tune: 'animation' as Tune,
      /** `auto` picks the lowest level the size and rate allow; hardware decoders check it. */
      level: 'auto',
      /** Some players freeze on the first frame of a stream with B-frames. */
      bframes: 0,
      /** `tv` (limited) is what every player assumes for untagged BT.709 video. */
      range: 'tv' as Range,
      max_bytes: null as number | null,
    },
    gif: {
      /** 100/n only: GIF delays are whole centiseconds, and 1 cs or less plays as 10 cs. */
      fps: 25,
      /** Pixels; null is the 1× (CSS pixel) width. */
      width: null as number | null,
      colors: 256,
      stats_mode: 'full' as StatsMode,
      /** Dithering bloats flat UI captures and makes edges crawl between frames. */
      dither: 'none' as Dither,
      /** 0 loops forever; -1 plays once; n repeats n more times. */
      loop: 0,
      /** 5 MiB is camo's limit on a proxied README image; npm and PyPI show this file. */
      max_bytes: README_BUDGET as number | null,
    },
    webp: {
      /**
       * 25 costs two thirds of 50 (6.0 to 4.0 MB on a 25.8 s window demo); use 50 for
       * scroll- or animation-heavy UI. Rates dividing 1000 keep every frame the same length.
       */
      fps: 25,
      /** 80 and 90 showed no visible fringing on UI text in one sample take. */
      quality: 80,
      lossless: false,
      /** 0–6; higher is slower and smaller. */
      compression_level: 6,
      width: null as number | null,
      loop: 0,
      max_bytes: README_BUDGET as number | null,
    },
    /** AV1 in WebM, which a page offers before the MP4 to browsers that decode AV1. */
    webm: {
      /** Frames per second; null keeps the capture rate. */
      fps: null as number | null,
      /** Device pixels per CSS pixel; null keeps the capture scale. */
      scale: null as number | null,
      /**
       * SVT-AV1's quality, 0–63: lower is better and larger. 35 matched the web MP4's luma
       * SSIM on the terminal sample (0.99970 against 0.99967) at 64% of its size.
       */
      crf: 35,
      /** SVT-AV1's speed, 0–13: 4 was 8% smaller than 6 and took 3 times as long. */
      preset: 6,
      max_bytes: null as number | null,
    },
    still: {
      /** Seconds into the take; null is the last frame, which shows the outcome. */
      at: null as number | null,
      width: null as number | null,
    },
  },
  /** How the GUI stage frames the window and draws its cursor, badges, and captions. */
  stage: {
    /** `classic` keeps the grey band and legacy cursor; `studio` frames on a backdrop with 1× cursor and floating pills. */
    style: 'classic' as StageStyle,
    /** Studio backdrop preset (`mist`, `slate`, `dusk`, `midnight`, `paper`, or `none`). */
    backdrop: 'mist' as StageBackdrop,
    /** CSS pixels of studio backdrop around the window. */
    padding: 36,
    /** Show captions; null inherits `video.overlays`. */
    captions: null as boolean | null,
    /** Show keystroke badges; null inherits `video.overlays`. */
    badges: null as boolean | null,
    /** Where keystroke badges sit on the window (`bottom-left`, `bottom-right`, `bottom-center`, `top-right`, `top-center`, `top-left`, `center`). */
    badges_position: DEFAULT_BADGE_POSITION,
    /** Keystroke badge scale (`small`, `medium`, `large`, `xlarge`). */
    badges_size: DEFAULT_BADGE_SIZE,
    /** Keystroke badge corner radius in CSS pixels (0 for square); null uses the size tier's default. */
    badges_radius: null as number | null,
    /** Show callout panes and drop-in titles; null inherits `video.overlays`. */
    callouts: null as boolean | null,
    /** Default callout placement (`lower-right`, `lower-center`, `center`, `bottom-center`, `upper-center`, `top-center`, `lower-left`). */
    callout_position: DEFAULT_CALLOUT_POSITION,
    /** Default callout surface (`glass`, `light-glass`, `backdrop`, `scrim`, `solid`). */
    callout_surface: DEFAULT_CALLOUT_SURFACE,
    /** Default callout scale (`small`, `medium`, `large`, `xlarge`). */
    callout_size: DEFAULT_CALLOUT_SIZE,
    /** Default corner radius (CSS pixels) of callout panes; 0 draws crisp square corners. */
    callout_radius: DEFAULT_CALLOUT_RADIUS,
    /** Default seconds a callout takes to fade in, and again to fade out. */
    callout_fade: DEFAULT_CALLOUT_FADE,
    /** Optional hex accent color (e.g. `#6366F1`) for studio callout eyebrows; null stays monochrome. */
    accent: null as string | null,
    /** Optional path (relative to scenario) to a trailing mark image placed on a framed window's title bar. */
    title_bar_mark: null as string | null,
    /** Height in CSS pixels for `stage.title_bar_mark` (default 13 pt, matching macOS title-bar accessories). */
    title_bar_mark_height: DEFAULT_TITLE_BAR_MARK_HEIGHT,
    /** Show chapter headings; null inherits `video.overlays`. */
    chapters: null as boolean | null,
    /** Show the scenario title; null inherits `video.overlays` in classic and is off in studio. */
    title: null as boolean | null,
    /** Seconds an idle cursor stays visible before fading; null is off in classic and 1.8 s in studio, 0 disables hiding. */
    cursor_idle_seconds: null as number | null,
  },
  /** GUI captions. */
  captions: {
    /** Seconds a caption stays at least: long enough to read a line. */
    min_seconds: CAPTION_SECONDS,
    /** Seconds a caption takes to fade in, and again to fade out. */
    fade: LOOK.caption.fade,
  },
  /** GUI zoom steps. */
  zoom: {
    /** How far a `zoom` step magnifies when it names no scale. */
    scale: 1.5,
    /** Seconds a zoom takes to arrive, and again to leave. */
    ramp: LOOK.zoom.ramp,
  },
  /** What no frame of a GUI take may show (the `hygiene` check). */
  hygiene: {
    /** Words denied besides the built-in rules: home directory, user, host, and paths. */
    deny: [] as string[],
    /** Exact strings the word rules let pass, each with its reason; never a path. */
    allow: [] as Allowance[],
  },
  /** How a GUI step waits for the page. */
  wait: {
    /** Seconds one wait may take before the take fails; gui-demo's slowest real wait took 1.9 s. */
    timeout: 20,
    /**
     * Frames the page must stay still for a wait to resolve: 67 ms at 60 Hz. Two resolved
     * waits between the two halves of a view that arrives in parts; four did not in 25 takes.
     */
    still_frames: 4,
    /** Seconds between reads of the page's visible text during a wait or the tail, for `hygiene`. */
    scan_interval: 0.25,
  },
  /** What `vidtk audit` counts as the page reading its subject. */
  audit: {
    /**
     * Regular expressions over a request's address (its path, for the page's own origin)
     * for requests that are not reads: a long-lived event stream, versioned static assets.
     */
    ignore: ['^data:'] as string[],
  },
  /** Thresholds of the GUI checks. */
  verify: {
    /** CSS pixels a cursor may lie outside its target and still be on it: half a device pixel at 2×. */
    cursor_slack: 0.5,
    /** Seconds a busy state may show in a hold or anywhere filmed: any a viewer sees is a defect. */
    busy_seconds: 0,
  },
  /**
   * How `vidtk prepare` names a demo's delivery set, and how `embed` and `check` place
   * it in a README. No value names a host: a set is served from any base URL.
   */
  publish: {
    /** The set's base name; null is the scenario file's name without its extension. */
    name: null as string | null,
    /**
     * Hex characters of the set id: 12 is 48 bits, so two of a demo's handful of sets
     * collide with odds under 1 in 10^13, and a name stays short enough to read.
     */
    set_id_length: 12,
    /** Relative to the repository root. */
    readme: 'README.md',
    /**
     * The committed declaration, relative to the repository root: the set's manifest plus
     * where it is served. `{name}` is the name.
     */
    declaration: 'docs/demos/{name}.json',
    /** The comment pair around the embed: `<!-- vidtk:demo -->` … `<!-- /vidtk:demo -->`. */
    marker: 'vidtk:{name}',
    /** CSS pixels for the `<img>`; null leaves it to the page, which fits its column. */
    width: null as number | null,
    /** The image's alt text; null is the scenario's `title`. */
    alt: null as string | null,
    /**
     * The `<img>` npm and PyPI show: `auto` is the GIF unless it is missing or over
     * `video.gif.max_bytes`, then the still.
     */
    fallback: 'auto' as PublishFallback,
    /** The text of the link to the MP4 under the image. */
    link_text: 'Watch the demo as an MP4 video',
    /** Seconds `check` waits for each file it reads from a base URL. */
    timeout: 120,
  },
};

export const PUBLISH_FALLBACKS = ['auto', 'gif', 'still'] as const;
export type PublishFallback = (typeof PUBLISH_FALLBACKS)[number];

export const PRESETS = [
  'ultrafast',
  'superfast',
  'veryfast',
  'faster',
  'fast',
  'medium',
  'slow',
  'slower',
  'veryslow',
  'placebo',
] as const;
export type Preset = (typeof PRESETS)[number];
export const TUNES = ['animation', 'film', 'grain', 'stillimage', 'none'] as const;
export type Tune = (typeof TUNES)[number];
export const RANGES = ['tv', 'pc'] as const;
export type Range = (typeof RANGES)[number];
export const STATS_MODES = ['full', 'diff', 'single'] as const;
export type StatsMode = (typeof STATS_MODES)[number];
export const DITHERS = [
  'none',
  'bayer',
  'heckbert',
  'floyd_steinberg',
  'sierra2',
  'sierra2_4a',
  'sierra3',
  'burkes',
  'atkinson',
] as const;
export type Dither = (typeof DITHERS)[number];

const H264_LEVEL_NAMES = [
  '3.1',
  '3.2',
  '4.0',
  '4.1',
  '4.2',
  '5.0',
  '5.1',
  '5.2',
  '6.0',
  '6.1',
  '6.2',
];

const UNITS: Record<string, number> = {
  b: 1,
  kb: 1e3,
  mb: 1e6,
  gb: 1e9,
  kib: 1024,
  mib: 1024 ** 2,
  gib: 1024 ** 3,
};

/** Bytes from a number or a size such as `5MB`, `800 KB`, or `2MiB` (KB and MB are decimal). */
export function parseBytes(value: number | string): number {
  if (typeof value === 'number') {
    return value;
  }
  const match = /^\s*(\d+(?:\.\d+)?)\s*([a-z]*)\s*$/i.exec(value);
  const unit = UNITS[(match?.[2] ?? '').toLowerCase() || 'b'];
  if (!match || unit === undefined) {
    throw new Error(`expected a size such as 5MB or 800KB, got "${value}"`);
  }
  return Math.round(Number(match[1]) * unit);
}

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'a colour such as #1b2130');
const maxBytes = z
  .union([z.number().int().positive(), z.string()])
  .nullable()
  .transform((value, ctx) => {
    if (value === null) {
      return null;
    }
    try {
      const bytes = parseBytes(value);
      if (bytes <= 0) {
        throw new Error(`expected a size above 0, got "${String(value)}"`);
      }
      return bytes;
    } catch (error) {
      ctx.addIssue({ code: 'custom', message: (error as Error).message });
      return z.NEVER;
    }
  });
const width = z.number().int().min(16).max(7680).nullable();

/**
 * An H.264 level, named as a string such as `4.1`. YAML reads an unquoted `4.1` as a
 * number and `4.0` as 4, in a file and in `--set` alike, so a number is read as the level
 * name with one decimal.
 */
const level = z.preprocess(
  (value) => (typeof value === 'number' ? value.toFixed(1) : value),
  z.enum(['auto', ...H264_LEVEL_NAMES]),
);

/** True when a GIF at `fps` plays as encoded: 100/fps is a whole delay of 2 cs or more. */
export function gifRateOk(fps: number): boolean {
  const delay = 100 / fps;
  return Math.abs(delay - Math.round(delay)) < 0.01 && Math.round(delay) >= 2;
}

const D = DEFAULTS;
const Terminal = z
  .strictObject({
    cols: z.number().int().min(20).max(400).default(D.terminal.cols),
    rows: z.number().int().min(5).max(200).default(D.terminal.rows),
    font_size: z.number().min(8).max(48).default(D.terminal.font_size),
    font_family: z.string().min(1).default(D.terminal.font_family),
    line_height: z.number().min(1).max(2).default(D.terminal.line_height),
    theme: z
      .strictObject({
        foreground: hex.default(D.terminal.theme.foreground),
        background: hex.default(D.terminal.theme.background),
        palette: z.array(hex).length(16).default(D.terminal.theme.palette),
      })
      .prefault({}),
  })
  .prefault({});

const Window = z
  .strictObject({
    width: z.number().int().min(160).max(3840).default(D.window.width),
    height: z.number().int().min(120).max(2160).default(D.window.height),
    theme: z.enum(THEMES).default(D.window.theme),
  })
  .prefault({});

const Macos = z
  .strictObject({ host: z.string().min(1).nullable().default(D.macos.host) })
  .prefault({});

const fraction = z.number().min(0).max(1);
const Pointer = z
  .strictObject({
    seed: z.number().int().default(D.pointer.seed),
    fitts_a: z.number().min(0).max(1).default(D.pointer.fitts_a),
    fitts_b: z.number().min(0).max(1).default(D.pointer.fitts_b),
    jitter: z.number().min(0).max(1).default(D.pointer.jitter),
    bow: z.number().min(0).max(0.5).default(D.pointer.bow),
    start: z.tuple([fraction, fraction]).default(D.pointer.start),
  })
  .prefault({});

const Camera = z
  .strictObject({
    name: z.enum(CAMERA_NAMES).default(D.video.camera.name),
    format: z.enum(FRAME_FORMATS).default(D.video.camera.format),
    quality: z.number().int().min(1).max(100).default(D.video.camera.quality),
    fps: z.number().int().min(1).max(120).default(D.video.camera.fps),
    frame: z.boolean().default(D.video.camera.frame),
    main_thread_animations: z.boolean().default(D.video.camera.main_thread_animations),
  })
  .prefault({});

const Stage = z
  .strictObject({
    style: z.enum(STAGE_STYLES).default(D.stage.style),
    backdrop: z.enum(STAGE_BACKDROPS).default(D.stage.backdrop),
    padding: z.number().int().min(0).max(200).default(D.stage.padding),
    captions: z.boolean().nullable().default(D.stage.captions),
    badges: z.boolean().nullable().default(D.stage.badges),
    badges_position: z.enum(BADGE_POSITIONS).default(D.stage.badges_position),
    badges_size: z.enum(BADGE_SIZES).default(D.stage.badges_size),
    badges_radius: z.number().int().min(0).max(32).nullable().default(D.stage.badges_radius),
    callouts: z.boolean().nullable().default(D.stage.callouts),
    callout_position: z.enum(CALLOUT_POSITIONS).default(D.stage.callout_position),
    callout_surface: z.enum(CALLOUT_SURFACES).default(D.stage.callout_surface),
    callout_size: z.enum(CALLOUT_SIZES).default(D.stage.callout_size),
    callout_radius: z.number().int().min(0).max(32).default(D.stage.callout_radius),
    callout_fade: z.number().min(0).max(5).default(D.stage.callout_fade),
    accent: z
      .string()
      .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, 'a hex color such as #6366F1')
      .nullable()
      .default(D.stage.accent),
    title_bar_mark: z.string().min(1).nullable().default(D.stage.title_bar_mark),
    title_bar_mark_height: z.number().positive().max(48).default(D.stage.title_bar_mark_height),
    chapters: z.boolean().nullable().default(D.stage.chapters),
    title: z.boolean().nullable().default(D.stage.title),
    cursor_idle_seconds: z.number().min(0).max(60).nullable().default(D.stage.cursor_idle_seconds),
  })
  .prefault({});

const Captions = z
  .strictObject({
    min_seconds: z.number().positive().max(60).default(D.captions.min_seconds),
    fade: z.number().min(0).max(5).default(D.captions.fade),
  })
  .prefault({});

const Zoom = z
  .strictObject({
    scale: z.number().min(1).max(4).default(D.zoom.scale),
    ramp: z.number().positive().max(5).default(D.zoom.ramp),
  })
  .prefault({});

const Hygiene = z
  .strictObject({
    deny: z.array(z.string().min(1)).default(D.hygiene.deny),
    allow: z
      .array(z.strictObject({ text: z.string().min(1), reason: z.string().min(1) }))
      .default(D.hygiene.allow),
  })
  .prefault({});

const Wait = z
  .strictObject({
    timeout: z.number().positive().max(3600).default(D.wait.timeout),
    still_frames: z.number().int().min(1).max(120).default(D.wait.still_frames),
    scan_interval: z.number().min(0.01).max(10).default(D.wait.scan_interval),
  })
  .prefault({});

const isPattern = (source: string): boolean => {
  try {
    new RegExp(source);
    return true;
  } catch {
    return false;
  }
};

const Audit = z
  .strictObject({
    ignore: z
      .array(z.string().min(1).refine(isPattern, 'not a regular expression'))
      .default(D.audit.ignore),
  })
  .prefault({});

const Verify = z
  .strictObject({
    cursor_slack: z.number().min(0).max(100).default(D.verify.cursor_slack),
    busy_seconds: z.number().nonnegative().default(D.verify.busy_seconds),
  })
  .prefault({});

const Typing = z
  .strictObject({
    wpm: z.number().min(20).max(250).default(D.typing.wpm),
    seed: z.number().int().default(D.typing.seed),
    jitter: z.number().min(0).max(1).default(D.typing.jitter),
  })
  .prefault({});

const Web = z
  .strictObject({
    // At least 1 fps, so the keyframe interval (5 s of frames) is at least one frame.
    fps: z.number().min(1).max(120).nullable().default(D.video.web.fps),
    // At least a quarter, so the smallest stage still scales to whole, even pixels.
    scale: z.number().min(0.25).max(4).nullable().default(D.video.web.scale),
    crf: z.number().min(0).max(51).default(D.video.web.crf),
    preset: z.enum(PRESETS).default(D.video.web.preset),
    tune: z.enum(TUNES).default(D.video.web.tune),
    level: level.default(D.video.web.level),
    bframes: z.number().int().min(0).max(16).default(D.video.web.bframes),
    range: z.enum(RANGES).default(D.video.web.range),
    max_bytes: maxBytes.default(D.video.web.max_bytes),
  })
  .prefault({});

const Gif = z
  .strictObject({
    fps: z
      .number()
      .min(1) // a frame delay of at most 100 cs; a GIF holds at most 65535
      .refine(gifRateOk, 'a GIF rate must be 100/n: 50, 33.333, 25, 20, ...')
      .default(D.video.gif.fps),
    width: width.default(D.video.gif.width),
    colors: z.number().int().min(2).max(256).default(D.video.gif.colors),
    stats_mode: z.enum(STATS_MODES).default(D.video.gif.stats_mode),
    dither: z.enum(DITHERS).default(D.video.gif.dither),
    loop: z.number().int().min(-1).max(65535).default(D.video.gif.loop),
    max_bytes: maxBytes.default(D.video.gif.max_bytes),
  })
  .prefault({});

const Webp = z
  .strictObject({
    fps: z.number().positive().max(120).default(D.video.webp.fps),
    quality: z.number().min(0).max(100).default(D.video.webp.quality),
    lossless: z.boolean().default(D.video.webp.lossless),
    compression_level: z.number().int().min(0).max(6).default(D.video.webp.compression_level),
    width: width.default(D.video.webp.width),
    loop: z.number().int().min(0).max(65535).default(D.video.webp.loop),
    max_bytes: maxBytes.default(D.video.webp.max_bytes),
  })
  .prefault({});

const Webm = z
  .strictObject({
    // The same floors as web's: a keyframe interval of at least one frame, and whole pixels.
    fps: z.number().min(1).max(120).nullable().default(D.video.webm.fps),
    scale: z.number().min(0.25).max(4).nullable().default(D.video.webm.scale),
    crf: z.number().int().min(0).max(63).default(D.video.webm.crf),
    preset: z.number().int().min(0).max(13).default(D.video.webm.preset),
    max_bytes: maxBytes.default(D.video.webm.max_bytes),
  })
  .prefault({});

const Still = z
  .strictObject({
    at: z.number().nonnegative().nullable().default(D.video.still.at),
    width: width.default(D.video.still.width),
  })
  .prefault({});

/** The video fields, less the backend, so each scenario schema can constrain it. */
const VIDEO_FIELDS = {
  camera: Camera,
  overlays: z.boolean().default(D.video.overlays),
  fps: z.number().int().min(1).max(120).default(D.video.fps),
  scale: z.number().int().min(1).max(4).default(D.video.scale),
  margin: z.number().int().min(0).max(400).default(D.video.margin),
  hold_end: z.number().nonnegative().default(D.video.hold_end),
  web: Web,
  gif: Gif,
  webp: Webp,
  webm: Webm,
  still: Still,
};

/** The `video` settings with the backend each scenario schema allows; a GUI scenario must name its backend. */
export function videoSettings<B extends z.ZodType<Backend>>(backend: B) {
  return z.strictObject({ backend, ...VIDEO_FIELDS });
}

/** A path inside the repository, with `/` separators: never absolute, never `..`. */
const repoPath = z
  .string()
  .min(1)
  .refine(
    (path) => !path.startsWith('/') && !path.includes('\\') && !path.split('/').includes('..'),
    'a path relative to the repository root, without `..`',
  );
/** Letters, digits, `.`, `_`, and `-`, as a release asset or file name allows. */
export const NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

const Publish = z
  .strictObject({
    name: z
      .string()
      .regex(NAME_PATTERN, 'letters, digits, `.`, `_`, and `-`')
      .nullable()
      .default(D.publish.name),
    set_id_length: z.number().int().min(8).max(64).default(D.publish.set_id_length),
    readme: repoPath.default(D.publish.readme),
    declaration: repoPath
      .refine(
        (path) => path.endsWith('.json') && !path.split('/').slice(0, -1).join('/').includes('{'),
        'a .json path, with `{name}` only in the file name',
      )
      .default(D.publish.declaration),
    marker: z
      .string()
      .regex(/^[A-Za-z0-9:._{}-]+$/, 'letters, digits, `:`, `.`, `_`, `-`, and `{name}`')
      .default(D.publish.marker),
    width: width.default(D.publish.width),
    alt: z.string().trim().min(1).nullable().default(D.publish.alt),
    fallback: z.enum(PUBLISH_FALLBACKS).default(D.publish.fallback),
    link_text: z.string().trim().min(1).default(D.publish.link_text),
    timeout: z.number().positive().default(D.publish.timeout),
  })
  .prefault({});

/** The settings fields, which a scenario file holds at its top level. */
export const SETTINGS_SHAPE = {
  channel: z.enum(CHANNEL_NAMES).nullable().default(D.channel),
  deliveries: z
    .array(z.enum(DELIVERY_NAMES))
    .min(1)
    .refine((list) => new Set(list).size === list.length, 'each delivery once')
    .default(D.deliveries),
  limits: z
    .strictObject({
      max_seconds: z.number().positive().nullable().default(D.limits.max_seconds),
      aspect: z
        .tuple([z.number().positive(), z.number().positive()])
        .refine(([narrowest, widest]) => narrowest <= widest, '[narrowest, widest]')
        .nullable()
        .default(D.limits.aspect),
      max_width: z.number().int().positive().nullable().default(D.limits.max_width),
      max_height: z.number().int().positive().nullable().default(D.limits.max_height),
    })
    .prefault({}),
  terminal: Terminal,
  window: Window,
  macos: Macos,
  typing: Typing,
  pointer: Pointer,
  lead_in: z.number().nonnegative().default(D.lead_in),
  hold: z.number().nonnegative().default(D.hold),
  tail: z.number().nonnegative().default(D.tail),
  video: videoSettings(z.enum(BACKENDS).default(D.video.backend)).prefault({}),
  stage: Stage,
  captions: Captions,
  zoom: Zoom,
  hygiene: Hygiene,
  wait: Wait,
  audit: Audit,
  verify: Verify,
  publish: Publish,
};
const SettingsSchema = z.strictObject(SETTINGS_SHAPE);
export type Settings = z.infer<typeof SettingsSchema>;
export type VideoSettings = Settings['video'];
export type PublishSettings = Settings['publish'];

/** Where a value came from: a flag, the file, a channel (`channel:x`), or the default. */
export const SourceSchema = z.union([
  z.enum(['flag', 'file', 'default']),
  z.templateLiteral(['channel:', z.enum(CHANNEL_NAMES)]),
]);
export type Source = z.infer<typeof SourceSchema>;
export interface ResolvedSetting {
  key: string;
  value: unknown;
  source: Source;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Every settable path, in `DEFAULTS` order: a leaf is a scalar, null, or a list. */
export function settingKeys(node: unknown = DEFAULTS, prefix = ''): string[] {
  if (!isRecord(node)) {
    return [prefix];
  }
  return Object.entries(node).flatMap(([key, value]) =>
    settingKeys(value, prefix ? `${prefix}.${key}` : key),
  );
}

export function getPath(node: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((at, part) => (isRecord(at) ? at[part] : undefined), node);
}

function hasPath(node: unknown, key: string): boolean {
  const parts = key.split('.');
  const last = parts.pop() ?? '';
  const parent = parts.length === 0 ? node : getPath(node, parts.join('.'));
  return isRecord(parent) && last in parent;
}

function setPath(node: Record<string, unknown>, key: string, value: unknown): void {
  const parts = key.split('.');
  let at = node;
  for (const part of parts.slice(0, -1)) {
    if (!isRecord(at[part])) {
      at[part] = {};
    }
    at = at[part] as Record<string, unknown>;
  }
  at[parts.at(-1)!] = value;
}

/** One `--set` override: a known path and its value, parsed as YAML (`18`, `true`, `null`). */
export interface Override {
  key: string;
  value: unknown;
}

export function parseOverride(text: string): Override {
  const at = text.indexOf('=');
  if (at <= 0) {
    throw new CliError(`--set takes <path>=<value>, got "${text}"`);
  }
  const key = text.slice(0, at).trim();
  if (!settingKeys().includes(key)) {
    const near = settingKeys().filter((k) => k.split('.').at(-1) === key.split('.').at(-1));
    throw new CliError(
      `unknown setting "${key}"${near.length ? `; did you mean ${near.join(' or ')}?` : ''} ` +
        '(`vidtk settings` lists them)',
    );
  }
  return { key, value: overrideValue(text.slice(at + 1), key) };
}

/**
 * A `--set` value, read as YAML so that `18`, `true`, `null`, and `[a, b]` are typed. A
 * `#` at its start or after a space starts a YAML comment, which would drop the rest
 * (`#ffffff` would be null, `Fira Code #2` would be `Fira Code`), so a value YAML would
 * read a comment in is the text as given. Quote it to have YAML read it: `"#ffffff"`.
 */
export function overrideValue(text: string, key = 'value'): unknown {
  return yamlHasComment(text) ? text.trim() : parseYaml(text, `--set ${key}`);
}

/** `over` laid on `under`: records merge key by key; any other value replaces. */
function layer(
  under: Record<string, unknown>,
  over: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...under };
  for (const [key, value] of Object.entries(over)) {
    const below = merged[key];
    merged[key] = isRecord(below) && isRecord(value) ? layer(below, value) : value;
  }
  return merged;
}

/** The channel the overrides name, else the one the file names: null, a name, or a typo. */
function namedChannel(raw: Record<string, unknown>, overrides: readonly Override[]): unknown {
  const flagged = overrides.filter((o) => o.key === 'channel').at(-1);
  return flagged === undefined ? raw.channel : flagged.value;
}

/** A channel's values as a document, ready to lay a file over. */
function channelDocument(name: ChannelName): Record<string, unknown> {
  const document: Record<string, unknown> = {};
  for (const [key, { value }] of Object.entries(CHANNELS[name].values)) {
    setPath(document, key, structuredClone(value));
  }
  return document;
}

/**
 * The document a schema reads: the named channel's values, then a copy of the parsed
 * file over them, then the overrides over both. An unknown channel adds nothing here;
 * the schema refuses it by name.
 */
export function withOverrides(raw: unknown, overrides: readonly Override[]): unknown {
  const copy = isRecord(raw) ? structuredClone(raw) : {};
  const named = namedChannel(copy, overrides);
  const layered = isChannelName(named) ? layer(channelDocument(named), copy) : copy;
  for (const { key, value } of overrides) {
    setPath(layered, key, value);
  }
  return layered;
}

/** Each setting's value and where it came from. */
export function settingSources(
  settings: Settings,
  raw: unknown,
  overrides: readonly Override[],
): ResolvedSetting[] {
  const flagged = new Set(overrides.map((o) => o.key));
  const { channel } = settings;
  const fromChannel = new Set(channel === null ? [] : Object.keys(CHANNELS[channel].values));
  return settingKeys().map((key) => ({
    key,
    value: getPath(settings, key),
    source: flagged.has(key)
      ? 'flag'
      : hasPath(raw, key)
        ? 'file'
        : channel !== null && fromChannel.has(key)
          ? `channel:${channel}`
          : 'default',
  }));
}

/** Format a schema's issues as one line each, named by path. */
export function issueLines(error: z.ZodError): string {
  return error.issues
    .map((issue) => `  ${issue.path.join('.') || '(top level)'}: ${issue.message}`)
    .join('\n');
}

/**
 * Settings from an optional settings file (a scenario file works: its settings fields
 * are read and the rest ignored) and overrides.
 */
export function resolveSettings(
  raw: unknown,
  overrides: readonly Override[] = [],
  file = 'settings',
): { settings: Settings; sources: ResolvedSetting[] } {
  const picked = isRecord(raw)
    ? Object.fromEntries(Object.entries(raw).filter(([key]) => key in SETTINGS_SHAPE))
    : {};
  const result = SettingsSchema.safeParse(withOverrides(picked, overrides));
  if (!result.success) {
    throw new CliError(`${file}: invalid settings\n${issueLines(result.error)}`);
  }
  return {
    settings: result.data,
    sources: settingSources(result.data, picked, overrides),
  };
}
