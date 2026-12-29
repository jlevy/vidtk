/**
 * What the GUI stage draws over the footage, as pure functions of time: which captured
 * frame is showing, where the cursor is and which one, click ripples, key badges, the
 * caption, the chapter, and the zoom. The stage page (`stage/gui.html`) applies a state to
 * the DOM; `verify` computes the same states to say which frames of the master must
 * differ. Both import this file, as the terminal renderer and `verify` share one frame
 * rule. From Metabrowser's gui-demo (`core/overlays.mjs`); the look is now part of the
 * stage's data, so the settings that tune it reach the page and the checks alike.
 *
 * Every value that reaches a pixel is rounded here first, to a step large enough that one
 * step always changes the picture: a place to a device pixel, an opacity to a tenth or a
 * twentieth, a zoom to a 250th of its travel. Two times with the same `stateKey` then draw
 * the same frame, and two with different keys draw different ones, which is what lets the
 * frame-exact check ask for a change exactly where the key changes.
 *
 * This module runs in the stage page as well as in Node, so it imports nothing.
 */

/** Window CSS pixels. */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * A captured frame, shown from `t`; `content` is the index of the first frame with the
 * same picture, and `damage`, where it was worked out, bounds what differs from the frame
 * before.
 */
export interface StageFrame {
  t: number;
  file: string;
  content?: number;
  damage?: Rect;
}

export interface PointerPoint {
  t: number;
  x: number;
  y: number;
  cursor: string;
}

export interface Margin {
  top: number;
  side: number;
  bottom: number;
}

/** The look of the composite: sizes in CSS pixels of the stage, times in seconds. */
export interface Look {
  /** Around the window: the chapter sits in the top band, the badges and caption in the bottom. */
  margin: Margin;
  /** A still's margin: room for the window's shadow and nothing else. */
  stillMargin: Margin;
  /** With no text overlays: none, so the video is the window, edge to edge. */
  bareMargin: Margin;
  /** A click's ripple: a ring that grows from `from` to `to` in radius while it fades. */
  ripple: { seconds: number; from: number; to: number; opacity: number };
  /** A key's badge: how long it shows in all, and its fades in and out. */
  badge: { seconds: number; fadeIn: number; fadeOut: number };
  /** A caption's fades in and out; how long it shows is the scenario's. */
  caption: { fade: number };
  /** How long a zoom takes to arrive and to leave. */
  zoom: { ramp: number };
  /**
   * Two pointer samples further apart than this are a rest between two moves, and the
   * cursor waits at the first; closer, it is drawn part-way between them.
   */
  pointerGap: number;
}

export const LOOK: Readonly<Look> = {
  margin: { top: 56, side: 40, bottom: 104 },
  // The framed window's shadow (stage/gui.html, `#window.framed`) blurs 56 px and falls
  // 22 px, so it reaches 34 px above the window, 56 px beside it, and 78 px below.
  stillMargin: { top: 36, side: 56, bottom: 80 },
  bareMargin: { top: 0, side: 0, bottom: 0 },
  ripple: { seconds: 0.5, from: 5, to: 28, opacity: 0.6 },
  badge: { seconds: 1.5, fadeIn: 0.1, fadeOut: 0.3 },
  caption: { fade: 0.25 },
  zoom: { ramp: 0.6 },
  pointerGap: 0.06,
};

export const STAGE_STYLES = ['classic', 'studio'] as const;
export type StageStyle = (typeof STAGE_STYLES)[number];
export const STAGE_BACKDROPS = ['mist', 'slate', 'dusk', 'midnight', 'paper', 'none'] as const;
export type StageBackdrop = (typeof STAGE_BACKDROPS)[number];
export const BADGE_POSITIONS = [
  'bottom-right',
  'bottom-center',
  'bottom-left',
  'top-right',
  'top-center',
  'top-left',
  'center',
] as const;
export type BadgePosition = (typeof BADGE_POSITIONS)[number];
export const BADGE_SIZES = ['small', 'medium', 'large', 'xlarge'] as const;
export type BadgeSize = (typeof BADGE_SIZES)[number];
export const CALLOUT_POSITIONS = [
  'center',
  'lower-center',
  'bottom-center',
  'upper-center',
  'top-center',
  'lower-left',
  'lower-right',
] as const;
export type CalloutPosition = (typeof CALLOUT_POSITIONS)[number];
export const CALLOUT_SURFACES = ['glass', 'light-glass', 'backdrop', 'scrim', 'solid'] as const;
export type CalloutSurface = (typeof CALLOUT_SURFACES)[number];
export const CALLOUT_SIZES = ['small', 'medium', 'large', 'xlarge'] as const;
export type CalloutSize = (typeof CALLOUT_SIZES)[number];
/** Default keystroke badge placement in studio mode (opposite lower-right callouts). */
export const DEFAULT_BADGE_POSITION: BadgePosition = 'bottom-left';
/** Default keystroke badge scale: compact dark keycaps in studio mode. */
export const DEFAULT_BADGE_SIZE: BadgeSize = 'medium';
/** Default callout placement (lower-right, clear of center content and bottom-left keycaps). */
export const DEFAULT_CALLOUT_POSITION: CalloutPosition = 'lower-right';
/** Default callout surface: neutral dark translucent frosted glass. */
export const DEFAULT_CALLOUT_SURFACE: CalloutSurface = 'glass';
/** Default callout typographic and pane scale. */
export const DEFAULT_CALLOUT_SIZE: CalloutSize = 'medium';
/** Default fade-in and fade-out duration (seconds) for cubic-eased callouts and title cards. */
export const DEFAULT_CALLOUT_FADE = 0.5;
/** Default corner radius (CSS pixels) for callout panes: 0 draws crisp square corners. */
export const DEFAULT_CALLOUT_RADIUS = 0;
/** Default height (CSS pixels) for a trailing title-bar mark, matching macOS accessories. */
export const DEFAULT_TITLE_BAR_MARK_HEIGHT = 13;

/** Studio presentation and selective overlay configuration carried in `StageData`. */
export interface StudioConfig {
  style: StageStyle;
  backdrop: StageBackdrop;
  padding: number;
  captions: boolean | null;
  badges: boolean | null;
  badgesPosition?: BadgePosition;
  badgesSize?: BadgeSize;
  badgesRadius?: number | null;
  callouts?: boolean | null;
  calloutPosition?: CalloutPosition;
  calloutSurface?: CalloutSurface;
  calloutSize?: CalloutSize;
  calloutRadius?: number;
  calloutFade?: number;
  accent?: string | null;
  chapters: boolean | null;
  title: boolean | null;
  cursorIdleSeconds: number | null;
  /** Page-clock times (seconds) of every keydown in the take, for idle cursor hiding. */
  keydownTimes?: number[];
}

export interface StageCallout {
  t0: number;
  t1: number;
  image?: string;
  imageHeight?: number;
  eyebrow?: string;
  wordmark?: string;
  title?: string;
  body?: string;
  position: CalloutPosition;
  surface: CalloutSurface;
  size: CalloutSize;
  radius?: number;
  fadeIn: number;
  fadeOut: number;
}

export interface CalloutState {
  image?: string;
  imageHeight?: number;
  eyebrow?: string;
  wordmark?: string;
  title?: string;
  body?: string;
  position: CalloutPosition;
  surface: CalloutSurface;
  size: CalloutSize;
  radius?: number;
  opacity: number;
}

export interface StageData {
  title: string;
  /** Whether the stage draws its margin, chapter, title, key badges, and captions. */
  overlays: boolean;
  window: { width: number; height: number; scale: number };
  /** Seconds on the take clock, as every time here is. */
  duration: number;
  frames: StageFrame[];
  pointer: PointerPoint[];
  clicks: { t: number; x: number; y: number }[];
  keys: { t: number; until?: number; label: string }[];
  captions: { t0: number; t1: number; text: string }[];
  /** Optional timed callout panes and drop-in title cards (omitted when empty). */
  callouts?: StageCallout[];
  zooms: { t0: number; t1: number; rect: Rect; scale: number }[];
  chapters: { t: number; title: string }[];
  targets: { t: number; t1: number; step: number; name: string; rect: Rect }[];
  /**
   * When the camera filmed the window's frame: the title bar's height in CSS pixels and
   * its stills, each shown from `t`, plus an optional trailing brand mark. The stage draws
   * them above the content.
   */
  windowFrame?: {
    top: number;
    bars: { t: number; file: string }[];
    mark?: { file: string; height: number };
  };
  /** Present when studio styling or selective overlay / cursor-idle overrides are active. */
  studio?: StudioConfig;
  look: Look;
}

/** Hot spots and outer paint bounds of the stage's SVG cursors, in CSS pixels from the tip.
 * The bounds enclose the stroke and drop shadow. In headless Chrome at 1x, 2x and 4x,
 * the arrow painted up to 5, 5.5 and 5.75 CSS pixels left of its tip, respectively.
 */
export const CURSOR_ART = {
  arrow: { hotSpot: [1.4, 1.3], left: -6, top: -5, right: 23, bottom: 35 },
  hand: { hotSpot: [11.1, 1.3], left: -14, top: -5, right: 20, bottom: 35 },
  text: { hotSpot: [7, 13], left: -11, top: -18, right: 11, bottom: 20 },
} as const;

/** Hot spots and paint bounds of the unscaled 1× studio SVG cursors (stage/gui.html). */
export const STUDIO_CURSOR_ART = {
  arrow: { hotSpot: [1.5, 1.5], left: -5, top: -5, right: 18, bottom: 25 },
  hand: { hotSpot: [8.8, 2.2], left: -12, top: -5, right: 16, bottom: 25 },
  text: { hotSpot: [6, 10], left: -9, top: -13, right: 9, bottom: 13 },
} as const;

export type CursorKind = keyof typeof CURSOR_ART;

export const isStudioStage = (stage: StageData): boolean => stage.studio?.style === 'studio';
export const captionsEnabled = (stage: StageData): boolean =>
  stage.studio?.captions ?? stage.overlays;
export const badgesEnabled = (stage: StageData): boolean => stage.studio?.badges ?? stage.overlays;
export const calloutsEnabled = (stage: StageData): boolean =>
  stage.studio?.callouts ?? stage.overlays;
export const chaptersEnabled = (stage: StageData): boolean =>
  stage.studio?.chapters ?? stage.overlays;
export const titleEnabled = (stage: StageData): boolean =>
  stage.studio?.title ?? (isStudioStage(stage) ? false : stage.overlays);

/**
 * `frame` is the captured frame to draw, and `seen` the picture that shows: the `content`
 * of the newest frame whose change is in view, which is `frame`'s own except under a zoom
 * (`seenFrame`). `titleBar` is the title-bar still to draw, or -1 for none.
 */
export interface StageState {
  frame: number;
  seen: number;
  cursor: { x: number; y: number; kind: CursorKind; opacity?: number; scale?: number } | null;
  ripples: { x: number; y: number; radius: number; opacity: number }[];
  badges: { label: string; opacity: number; held?: boolean }[];
  caption: { text: string; opacity: number } | null;
  callout?: CalloutState;
  chapter: string;
  zoom: { scale: number; x: number; y: number };
  titleBar: number;
}

const snap = (value: number, step: number): number => Math.round(value / step) * step;
const tidy = (value: number): number => Math.round(value * 1000) / 1000;
const easeInOut = (u: number): number => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2);

/**
 * The captured frame showing at `t`: the last one at or before it, or -1 before the first.
 * A frame is shown from the first output frame at or after its own time, the terminal
 * renderer's rule.
 */
export function frameAt(frames: readonly { t: number }[], t: number): number {
  let low = 0;
  let high = frames.length - 1;
  let found = -1;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (frames[middle]!.t <= t) {
      found = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return found;
}

/** Where the cursor's tip is at `t`, in window CSS pixels, on the device-pixel grid. */
export function cursorAt(stage: StageData, t: number): StageState['cursor'] {
  const points = stage.pointer;
  if (points.length === 0) {
    return null;
  }
  let at = 0;
  for (let low = 0, high = points.length - 1; low <= high;) {
    const middle = (low + high) >> 1;
    if (points[middle]!.t <= t) {
      at = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  const from = points[at]!;
  const to = points[at + 1];
  let { x, y } = from;
  if (to !== undefined && t > from.t && to.t - from.t <= stage.look.pointerGap) {
    const u = (t - from.t) / (to.t - from.t);
    x = from.x + (to.x - from.x) * u;
    y = from.y + (to.y - from.y) * u;
  }
  const pixel = 1 / stage.window.scale;
  const kind = from.cursor === 'pointer' ? 'hand' : from.cursor === 'text' ? 'text' : 'arrow';
  return { x: tidy(snap(x, pixel)), y: tidy(snap(y, pixel)), kind };
}

export function ripplesAt(stage: StageData, t: number): StageState['ripples'] {
  const { seconds, from, to, opacity } = stage.look.ripple;
  const ripples: StageState['ripples'] = [];
  for (const click of stage.clicks) {
    const u = (t - click.t) / seconds;
    if (u >= 0 && u < 1) {
      ripples.push({
        x: click.x,
        y: click.y,
        radius: tidy(snap(from + (to - from) * (1 - (1 - u) ** 3), 0.5)),
        opacity: tidy(Math.max(snap(opacity * (1 - u), 0.05), 0.05)),
      });
    }
  }
  return ripples;
}

/** An overlay's opacity at `since` seconds into a life of `seconds`, in tenths. */
function fade(since: number, seconds: number, fadeIn: number, fadeOut: number): number {
  if (since < 0 || since >= seconds) {
    return 0;
  }
  const rising = fadeIn > 0 ? since / fadeIn : 1;
  const falling = fadeOut > 0 ? (seconds - since) / fadeOut : 1;
  return tidy(Math.max(snap(Math.min(rising, falling, 1), 0.1), 0.1));
}

/** Studio key badges fade in and out briskly so shortcuts read faster than section titles. */
const STUDIO_BADGE = { seconds: 1.15, fadeIn: 0.08, fadeOut: 0.2 } as const;

export function badgesAt(stage: StageData, t: number): StageState['badges'] {
  const studio = isStudioStage(stage);
  const { seconds, fadeIn, fadeOut } = studio ? STUDIO_BADGE : stage.look.badge;
  const result: StageState['badges'] = [];
  for (const key of stage.keys) {
    const baseLife = key.until !== undefined ? key.until - key.t + fadeOut : seconds;
    const life = studio ? Math.min(baseLife, stage.duration - key.t) : baseLife;
    if (life <= 0) {
      continue;
    }
    const opacity = fade(t - key.t, life, fadeIn, Math.min(fadeOut, life));
    if (opacity <= 0) {
      continue;
    }
    const held = key.until !== undefined && t >= key.t && t < key.until;
    result.push({ label: key.label, opacity, ...(held ? { held: true } : {}) });
  }
  return result;
}

export function captionAt(stage: StageData, t: number): StageState['caption'] {
  const edge = stage.look.caption.fade;
  for (const caption of stage.captions) {
    const opacity = fade(t - caption.t0, caption.t1 - caption.t0, edge, edge);
    if (opacity > 0) {
      return { text: caption.text, opacity };
    }
  }
  return null;
}

/** Smooth cubic-eased opacity (in 0.05 steps) so callouts glide in and out gently. */
function calloutFade(since: number, seconds: number, fadeIn: number, fadeOut: number): number {
  if (since < 0 || since >= seconds) {
    return 0;
  }
  const rising = fadeIn > 0 ? easeInOut(Math.min(since / fadeIn, 1)) : 1;
  const falling = fadeOut > 0 ? easeInOut(Math.min((seconds - since) / fadeOut, 1)) : 1;
  return tidy(Math.max(snap(Math.min(rising, falling, 1), 0.05), 0.05));
}

export function calloutAt(stage: StageData, t: number): CalloutState | null {
  const callouts = stage.callouts;
  if (callouts === undefined || callouts.length === 0) {
    return null;
  }
  for (const callout of callouts) {
    const life = callout.t1 - callout.t0;
    if (life <= 0) {
      continue;
    }
    const since = t - callout.t0;
    let opacity: number;
    if (callout.fadeOut === 0 && callout.t1 >= stage.duration && t >= callout.t1) {
      // An outro card with `fade_out: 0` at the end of the take stays lit into `hold_end`.
      opacity =
        callout.fadeIn > 0
          ? tidy(Math.max(snap(easeInOut(Math.min(since / callout.fadeIn, 1)), 0.05), 0.05))
          : 1;
    } else {
      opacity = calloutFade(since, life, callout.fadeIn, callout.fadeOut);
    }
    if (opacity > 0) {
      return {
        ...(callout.image === undefined ? {} : { image: callout.image }),
        ...(callout.imageHeight === undefined ? {} : { imageHeight: callout.imageHeight }),
        ...(callout.eyebrow === undefined ? {} : { eyebrow: callout.eyebrow }),
        ...(callout.wordmark === undefined ? {} : { wordmark: callout.wordmark }),
        ...(callout.title === undefined ? {} : { title: callout.title }),
        ...(callout.body === undefined ? {} : { body: callout.body }),
        position: callout.position,
        surface: callout.surface,
        size: callout.size,
        ...(callout.radius === undefined || callout.radius === DEFAULT_CALLOUT_RADIUS
          ? {}
          : { radius: callout.radius }),
        opacity,
      };
    }
  }
  return null;
}

/**
 * The zoom at `t`: the transform of the window's contents, a scale about the top left
 * corner after a shift, which brings the zoomed rectangle's middle toward the window's
 * and never shows past the footage's edge.
 */
export function zoomAt(stage: StageData, t: number): StageState['zoom'] {
  const { ramp } = stage.look.zoom;
  for (const zoom of stage.zooms) {
    const amount = Math.min((t - zoom.t0) / ramp, (zoom.t1 + ramp - t) / ramp, 1);
    if (amount <= 0) {
      continue;
    }
    const a = snap(easeInOut(amount), 1 / 250);
    if (a === 0) {
      continue;
    }
    const { width, height } = stage.window;
    const scale = 1 + (zoom.scale - 1) * a;
    const middleX = width / 2 + (zoom.rect.x + zoom.rect.w / 2 - width / 2) * a;
    const middleY = height / 2 + (zoom.rect.y + zoom.rect.h / 2 - height / 2) * a;
    return {
      scale: tidy(scale),
      x: tidy(Math.min(Math.max(width / 2 - middleX * scale, width - width * scale), 0)),
      y: tidy(Math.min(Math.max(height / 2 - middleY * scale, height - height * scale), 0)),
    };
  }
  return { scale: 1, x: 0, y: 0 };
}

/**
 * The newest captured frame, up to `frame`, that changed something inside what a zoom
 * shows. Zoomed in, a frame that changed only a part of the window now out of view draws
 * the same picture as the frame before it, so it is no change to ask the master for.
 */
export function seenFrame(stage: StageData, frame: number, zoom: StageState['zoom']): number {
  if (zoom.scale === 1) {
    return frame;
  }
  const { width, height } = stage.window;
  const left = -zoom.x / zoom.scale;
  const top = -zoom.y / zoom.scale;
  const right = left + width / zoom.scale;
  const bottom = top + height / zoom.scale;
  let seen = frame;
  while (seen > 0) {
    const damage = stage.frames[seen]?.damage;
    const inView =
      damage === undefined ||
      (damage.x < right &&
        damage.x + damage.w > left &&
        damage.y < bottom &&
        damage.y + damage.h > top);
    if (inView) {
      break;
    }
    seen -= 1;
  }
  return seen;
}

export function chapterAt(stage: StageData, t: number): string {
  let title = '';
  for (const chapter of stage.chapters) {
    if (chapter.t <= t) {
      title = chapter.title;
    }
  }
  return title;
}

export interface SizeOptions {
  /** A still: the window alone, with room for its shadow. */
  still?: boolean;
}

/**
 * The margin around the window: a still's, a studio backdrop's, none with no text
 * overlays, else the classic margin the chapter, badges, and captions sit in.
 */
export function marginOf(stage: StageData, options: SizeOptions = {}): Margin {
  if (options.still) {
    return stage.look.stillMargin;
  }
  if (isStudioStage(stage)) {
    const studio = stage.studio!;
    if (studio.backdrop === 'none') {
      return stage.look.bareMargin;
    }
    const p = studio.padding;
    const hasTop =
      (chaptersEnabled(stage) && stage.chapters.length > 0) ||
      (titleEnabled(stage) && stage.title !== '');
    const hasCaptions = captionsEnabled(stage) && stage.captions.length > 0;
    return {
      top: hasTop ? Math.max(p, 52) : p,
      side: p,
      bottom: hasCaptions ? Math.max(p, 74) : Math.max(p, 44),
    };
  }
  return stage.overlays ? stage.look.margin : stage.look.bareMargin;
}

/**
 * The stage's size in CSS pixels: the window, its title bar when the frame is drawn, and
 * the margins, rounded up to even numbers, which 4:2:0 video needs.
 */
export function stageSize(
  stage: StageData,
  options: SizeOptions = {},
): { width: number; height: number } {
  const even = (n: number): number => 2 * Math.ceil(n / 2);
  const { top, side, bottom } = marginOf(stage, options);
  return {
    width: even(stage.window.width + 2 * side),
    height: even(stage.window.height + (stage.windowFrame?.top ?? 0) + top + bottom),
  };
}

const CURSOR_FADE_IN = 0.12;
const CURSOR_FADE_OUT = 0.25;
const STUDIO_DEFAULT_IDLE_SECONDS = 1.8;
const KEYDOWN_HIDE_DELAY = 0.35;

/** Opacity (0..1, in tenths) of an auto-hiding cursor at `t`, or 1 when auto-hide is off. */
function cursorOpacityAt(stage: StageData, t: number): number {
  const idleSeconds =
    stage.studio?.cursorIdleSeconds ?? (isStudioStage(stage) ? STUDIO_DEFAULT_IDLE_SECONDS : null);
  if (idleSeconds === null || idleSeconds <= 0) {
    return 1;
  }
  const events: { t: number; click: boolean }[] = [];
  for (let i = 0; i < stage.pointer.length; i++) {
    const p = stage.pointer[i]!;
    const prev = stage.pointer[i - 1];
    // The parked initial sample at t <= 0 does not count as pointer motion on its own.
    const moved = prev !== undefined ? p.x !== prev.x || p.y !== prev.y : p.t > 0;
    if (moved) {
      events.push({ t: p.t, click: false });
    }
  }
  for (const click of stage.clicks) {
    events.push({ t: click.t, click: true });
  }
  if (events.length === 0) {
    return 0;
  }
  events.sort((a, b) => a.t - b.t);
  const keydowns = stage.studio?.keydownTimes;
  const hideTimeAfter = (activeT: number): number => {
    let hideAt = activeT + idleSeconds;
    if (keydowns !== undefined) {
      for (const kt of keydowns) {
        if (kt > activeT + 0.05) {
          hideAt = Math.min(hideAt, kt + KEYDOWN_HIDE_DELAY);
          break;
        }
      }
    }
    return hideAt;
  };
  let visibleFrom = -1;
  let hideAt = -1;
  let lastClick = Number.NEGATIVE_INFINITY;
  for (const e of events) {
    if (e.t > t) {
      break;
    }
    if (e.click) {
      lastClick = e.t;
    }
    if (visibleFrom < 0 || e.t >= hideAt + CURSOR_FADE_OUT) {
      visibleFrom = e.t;
    }
    hideAt = hideTimeAfter(e.t);
  }
  if (visibleFrom < 0) {
    return 0;
  }
  // Keep the cursor crisp and fully opaque during a click press.
  if (t - lastClick >= 0 && t - lastClick < 0.14) {
    return 1;
  }
  if (t >= hideAt + CURSOR_FADE_OUT) {
    return 0;
  }
  let alpha = 1;
  if (t - visibleFrom < CURSOR_FADE_IN) {
    alpha = Math.min(alpha, Math.max((t - visibleFrom) / CURSOR_FADE_IN, 0.1));
  }
  if (t > hideAt) {
    alpha = Math.min(alpha, (hideAt + CURSOR_FADE_OUT - t) / CURSOR_FADE_OUT);
  }
  const snapped = tidy(snap(alpha, 0.1));
  return snapped <= 0 ? 0 : Math.min(snapped, 1);
}

/** Tactile click press-dip scale in studio mode, undefined at rest. */
function cursorScaleAt(stage: StageData, t: number): number | undefined {
  if (!isStudioStage(stage)) {
    return undefined;
  }
  for (let i = stage.clicks.length - 1; i >= 0; i--) {
    const dt = t - stage.clicks[i]!.t;
    if (dt < 0) {
      continue;
    }
    if (dt < 0.06) {
      return 0.86;
    }
    if (dt < 0.13) {
      return 0.93;
    }
    break;
  }
  return undefined;
}

/**
 * In classic mode the cursor is a child of the zoom layer; in studio mode it sits in an
 * unscaled 1× layer over the zoomed footage, clipped by the content box below the title
 * bar. A tip outside the box can still leave part of its drawing or shadow inside it.
 */
function visibleCursor(
  stage: StageData,
  t: number,
  zoom: StageState['zoom'],
): StageState['cursor'] {
  const cursor = cursorAt(stage, t);
  if (cursor === null) {
    return null;
  }
  const studio = isStudioStage(stage);
  const inside = studio
    ? (() => {
        const art = STUDIO_CURSOR_ART[cursor.kind];
        const sx = cursor.x * zoom.scale + zoom.x;
        const sy = cursor.y * zoom.scale + zoom.y;
        return (
          sx + art.right > 0 &&
          sx + art.left < stage.window.width &&
          sy + art.bottom > 0 &&
          sy + art.top < stage.window.height
        );
      })()
    : (() => {
        const art = CURSOR_ART[cursor.kind];
        return (
          (cursor.x + art.right) * zoom.scale + zoom.x > 0 &&
          (cursor.x + art.left) * zoom.scale + zoom.x < stage.window.width &&
          (cursor.y + art.bottom) * zoom.scale + zoom.y > 0 &&
          (cursor.y + art.top) * zoom.scale + zoom.y < stage.window.height
        );
      })();
  if (!inside) {
    return null;
  }
  const opacity = cursorOpacityAt(stage, t);
  if (opacity <= 0) {
    return null;
  }
  const scale = cursorScaleAt(stage, t);
  return {
    ...cursor,
    ...(opacity < 1 ? { opacity } : {}),
    ...(scale !== undefined ? { scale } : {}),
  };
}

export function stateAt(stage: StageData, t: number): StageState {
  const frame = frameAt(stage.frames, t);
  const zoom = zoomAt(stage, t);
  const seen = seenFrame(stage, frame, zoom);
  const callout = calloutsEnabled(stage) ? calloutAt(stage, t) : null;
  return {
    frame,
    seen: stage.frames[seen]?.content ?? seen,
    cursor: visibleCursor(stage, t, zoom),
    ripples: ripplesAt(stage, t),
    badges: badgesEnabled(stage) ? badgesAt(stage, t) : [],
    caption: captionsEnabled(stage) ? captionAt(stage, t) : null,
    ...(callout === null ? {} : { callout }),
    chapter: chaptersEnabled(stage) ? chapterAt(stage, t) : '',
    zoom,
    titleBar: stage.windowFrame === undefined ? -1 : frameAt(stage.windowFrame.bars, t),
  };
}

/**
 * Two states with the same key draw the same picture: everything but which captured frame
 * is drawn, since `seen` says what of it shows. When an opaque full-stage `backdrop`
 * callout covers the entire stage (`opacity === 1`), nothing underneath is visible, so
 * only the callout itself determines the drawn pixels.
 */
export const stateKey = (state: StageState): string =>
  state.callout?.surface === 'backdrop' && state.callout.opacity === 1
    ? JSON.stringify({ callout: state.callout })
    : JSON.stringify({ ...state, frame: undefined });

/**
 * The time of every output frame whose picture differs from the frame before: the
 * stage's `eventTimes`, on the output's own grid. The renderer shows frame `i` at
 * `min(i / fps, duration)`, so the last frame is asked for at the duration itself.
 */
export function eventTimes(stage: StageData, fps: number): number[] {
  const times: number[] = [];
  let previous = stateKey(stateAt(stage, 0));
  for (let i = 1; i <= Math.ceil(stage.duration * fps); i++) {
    const t = Math.min(i / fps, stage.duration);
    const key = stateKey(stateAt(stage, t));
    if (key !== previous) {
      times.push(t);
      previous = key;
    }
  }
  return times;
}
