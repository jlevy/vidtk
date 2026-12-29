/**
 * The GUI stage's code, run in the stage page (stage/gui.html): lay the stage out, load a
 * take's stage data, and draw the state at a time. stage/gui.html says what the page is
 * for. Ported from gui-demo's `stage/stage.js`.
 *
 * The seek contract is the terminal stage's: `window.stage = { size, duration, eventTimes,
 * seek(t) }`, with `stageReady` or `stageError` set when loading ends. `seek` resolves once
 * the picture for `t` is decoded and laid out, so a screenshot taken after it is that
 * picture and nothing depends on how fast this machine draws. `describe` is what the last
 * seek drew, as the page measures it, for the checks that ask where the cursor and the
 * caption are.
 *
 * It imports only src/core/overlays.ts, which imports nothing, so the server can hand both
 * to the page as they are built.
 */

import {
  type BadgePosition,
  badgesEnabled,
  type CalloutPosition,
  type CalloutSurface,
  calloutsEnabled,
  captionsEnabled,
  chaptersEnabled,
  CURSOR_ART,
  DEFAULT_BADGE_POSITION,
  DEFAULT_BADGE_SIZE,
  eventTimes,
  isStudioStage,
  marginOf,
  type StageData,
  type StageState,
  stageSize,
  stateAt,
  STUDIO_CURSOR_ART,
  titleEnabled,
} from '../core/overlays.js';

/** A box of the stage, in its CSS pixels. */
interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** What one seek drew, as the page measures it. */
export interface Drawn {
  /** The content's box: the window CSS pixels the cursor and targets are measured in. */
  window: Box | null;
  tip: { x: number; y: number } | null;
  /** The caption's words, not the band they are centred in. */
  caption: Box | null;
  badges: (Box | null)[];
}

/** The page's contract with `vidtk render`. */
export interface StageApi {
  size: { width: number; height: number };
  duration: number;
  eventTimes: number[];
  seek(t: number): Promise<void>;
  describe(): Drawn;
}

declare global {
  interface Window {
    stage?: StageApi;
    stageReady?: boolean;
    stageError?: string;
  }
}

const element = (id: string): HTMLElement => {
  const found = document.getElementById(id);
  if (found === null) {
    throw new Error(`the stage page has no #${id}`);
  }
  return found;
};

const place = (target: HTMLElement | SVGElement, box: Record<string, number>): void => {
  for (const [side, value] of Object.entries(box)) {
    target.style.setProperty(side, `${value}px`);
  }
};

const STUDIO_KEY_LABELS: Record<string, string> = {
  Enter: '↵',
  Escape: 'Esc',
  Tab: '⇥',
  Shift: '⇧ Shift',
  Backspace: '⌫',
  Delete: '⌦',
  ArrowUp: '↑',
  ArrowDown: '↓',
  ArrowLeft: '←',
  ArrowRight: '→',
  ' ': 'Space',
};

const formatStudioKey = (label: string): string =>
  STUDIO_KEY_LABELS[label] ?? (/^[a-z]$/.test(label) ? label.toUpperCase() : label);

async function main(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const capture = query.get('mode') === 'capture';
  const fps = Number(query.get('fps') ?? 60);
  // A still: the window alone, with no overlay, on a transparent background.
  const still = query.get('still') === '1';

  const data = (await (await fetch('take/stage.json')).json()) as StageData;
  const studio = !still && isStudioStage(data);
  const { width, height } = data.window;
  const { top, side, bottom } = marginOf(data, { still });
  const size = stageSize(data, { still });
  const root = document.documentElement;
  root.classList.toggle('still', still);
  root.classList.toggle('studio', studio);
  if (studio && data.studio !== undefined) {
    root.dataset.backdrop = data.studio.backdrop;
  } else {
    delete root.dataset.backdrop;
  }
  // Classic with no text overlays: the window alone, edge to edge (stage/gui.html, `html.bare`).
  root.classList.toggle('bare', !still && !studio && !data.overlays);
  root.classList.toggle('play', !capture);
  // The window's title bar, when the frame is drawn, sits above the content.
  const inset = data.windowFrame?.top ?? 0;

  const stage = element('stage');
  const frame = element('window');
  const content = element('content');
  const titleBar = element('title-bar') as HTMLImageElement;
  const titleBarMark = element('title-bar-mark') as HTMLImageElement;
  const zoom = element('zoom');
  const pointerLayer = element('pointer-layer');
  const footage = element('footage') as HTMLImageElement;
  const ripples = element('ripples');
  const cursor = element('cursor');
  const badges = element('badges');
  const caption = element('caption');
  const calloutBackdrop = element('callout-backdrop');
  const callout = element('callout');
  const calloutImage = element('callout-image') as HTMLImageElement;
  const calloutEyebrow = element('callout-eyebrow');
  const calloutWordmark = element('callout-wordmark');
  const calloutTitle = element('callout-title');
  const calloutBody = element('callout-body');
  const chapter = element('chapter');
  const title = element('title');
  if (studio) {
    pointerLayer.append(ripples, cursor);
  }
  place(stage, size);
  place(frame, { left: side, top, width, height: height + inset });
  place(content, { top: inset, width, height });
  place(titleBar, { width, height: inset });
  if (data.windowFrame?.mark !== undefined) {
    const markHeight = data.windowFrame.mark.height;
    titleBarMark.src = `take/${data.windowFrame.mark.file}`;
    await titleBarMark.decode();
    place(titleBarMark, {
      height: markHeight,
      top: Math.max(0, (inset - markHeight) / 2),
    });
    titleBarMark.style.display = 'block';
  }
  if (data.studio?.accent) {
    stage.style.setProperty('--stage-accent', data.studio.accent);
  }
  frame.classList.toggle('framed', data.windowFrame !== undefined);
  place(footage, { width, height });
  const showChapter = chaptersEnabled(data);
  const showTitle = titleEnabled(data);
  const showBadges = badgesEnabled(data);
  const showCaptions = captionsEnabled(data);
  const showCallouts = !still && calloutsEnabled(data);
  chapter.style.display = showChapter ? '' : 'none';
  title.style.display = showTitle ? '' : 'none';
  badges.style.display = showBadges ? '' : 'none';
  caption.style.display = showCaptions ? '' : 'none';
  place(chapter, { left: side + (studio ? 0 : 4), height: top });
  place(title, { right: side + (studio ? 0 : 4), height: top });

  const contentTop = top + inset;
  const stageRight = size.width - side - width;
  const stageBottom = size.height - contentTop - height;
  const bareBackdrop = studio && data.studio?.backdrop === 'none';
  const badgesPosition: BadgePosition = data.studio?.badgesPosition ?? DEFAULT_BADGE_POSITION;
  const badgesSize = data.studio?.badgesSize ?? DEFAULT_BADGE_SIZE;
  const badgesRadius = data.studio?.badgesRadius ?? null;
  const customBadgePlacement =
    studio ||
    (data.studio?.badgesPosition !== undefined &&
      data.studio.badgesPosition !== DEFAULT_BADGE_POSITION) ||
    (data.studio?.badgesSize !== undefined && data.studio.badgesSize !== DEFAULT_BADGE_SIZE) ||
    badgesRadius !== null;
  badges.dataset.position = badgesPosition;
  badges.dataset.size = badgesSize;
  if (badgesRadius !== null) {
    badges.style.setProperty('--badge-radius', `${String(badgesRadius)}px`);
  }

  const positionBadges = (position: BadgePosition): void => {
    const prominent = badgesSize === 'large' || badgesSize === 'xlarge';
    const edge = prominent ? 24 : 18;
    const centerBottom = bareBackdrop && showCaptions ? (prominent ? 78 : 64) : prominent ? 24 : 22;
    switch (position) {
      case 'bottom-right':
        place(badges, { right: stageRight + edge, bottom: stageBottom + (prominent ? 44 : edge) });
        break;
      case 'bottom-center':
        place(badges, { left: side + width / 2, bottom: stageBottom + centerBottom });
        badges.style.transform = 'translateX(-50%)';
        break;
      case 'bottom-left':
        place(badges, { left: side + edge, bottom: stageBottom + (prominent ? 44 : edge) });
        break;
      case 'top-right':
        place(badges, { right: stageRight + edge, top: contentTop + edge });
        break;
      case 'top-center':
        place(badges, { left: side + width / 2, top: contentTop + edge });
        badges.style.transform = 'translateX(-50%)';
        break;
      case 'top-left':
        place(badges, { left: side + edge, top: contentTop + edge });
        break;
      case 'center':
        place(badges, { left: side + width / 2, top: contentTop + height / 2 });
        badges.style.transform = 'translate(-50%, -50%)';
        break;
    }
  };

  let captionPill: HTMLSpanElement | null = null;
  if (studio) {
    positionBadges(badgesPosition);
    if (bareBackdrop) {
      place(caption, { left: 24, right: 24, bottom: 18 });
    } else {
      place(caption, { left: side, right: side, top: top + height + inset, height: bottom });
    }
    captionPill = document.createElement('span');
    captionPill.id = 'caption-pill';
    captionPill.style.display = 'none';
    caption.replaceChildren(captionPill);
  } else {
    if (customBadgePlacement) {
      badges.classList.add('floating');
      positionBadges(badgesPosition);
    } else {
      place(badges, { left: side + 4, bottom: 0, height: bottom });
    }
    // The caption has the band's middle; the badges keep its left end.
    place(caption, { left: side + 180, right: side + 180, bottom: 0, height: bottom });
  }

  const isDarkBackdrop =
    studio &&
    (data.studio?.backdrop === 'slate' ||
      data.studio?.backdrop === 'dusk' ||
      data.studio?.backdrop === 'midnight');
  const calloutTone = isDarkBackdrop ? 'dark' : 'light';
  const positionCallout = (position: CalloutPosition, surface: CalloutSurface): void => {
    callout.style.left = '';
    callout.style.right = '';
    callout.style.top = '';
    callout.style.bottom = '';
    callout.style.transform = '';
    const fullStage = surface === 'backdrop' || surface === 'scrim';
    if (fullStage && position === 'center') {
      place(callout, { left: size.width / 2, top: size.height / 2 });
      callout.style.transform = 'translate(-50%, -50%)';
      return;
    }
    switch (position) {
      case 'center':
        place(callout, { left: side + width / 2, top: contentTop + height * 0.5 });
        callout.style.transform = 'translate(-50%, -50%)';
        break;
      case 'lower-center':
        place(callout, { left: side + width / 2, top: contentTop + height * 0.56 });
        callout.style.transform = 'translate(-50%, -50%)';
        break;
      case 'bottom-center':
        place(callout, { left: side + width / 2, bottom: stageBottom + 36 });
        callout.style.transform = 'translateX(-50%)';
        break;
      case 'upper-center':
        place(callout, { left: side + width / 2, top: contentTop + height * 0.28 });
        callout.style.transform = 'translate(-50%, -50%)';
        break;
      case 'top-center':
        place(callout, { left: side + width / 2, top: contentTop + 36 });
        callout.style.transform = 'translateX(-50%)';
        break;
      case 'lower-left':
        place(callout, { left: side + 28, bottom: stageBottom + 28 });
        break;
      case 'lower-right':
        place(callout, { right: stageRight + 28, bottom: stageBottom + 28 });
        break;
    }
  };
  title.textContent = showTitle ? data.title : '';
  const activeArt: Record<string, { readonly hotSpot: readonly [number, number] }> = studio
    ? STUDIO_CURSOR_ART
    : CURSOR_ART;
  const artAttr = studio ? 'data-studio-kind' : 'data-kind';
  for (const [kind, art] of Object.entries(activeArt)) {
    const [x, y] = art.hotSpot;
    const drawing = cursor.querySelector<SVGElement>(`[${artAttr}="${kind}"]`);
    if (drawing !== null) {
      place(drawing, { left: -x, top: -y });
    }
  }

  let shownFrame = -2;
  let shownBar = -2;
  let shownCalloutImage = '';
  /**
   * Draw one state. Everything but the footage is set at once; a new captured frame is
   * awaited until it is decoded.
   */
  async function draw(state: StageState): Promise<void> {
    if (state.frame !== shownFrame) {
      shownFrame = state.frame;
      const shown = data.frames[state.frame];
      if (shown === undefined) {
        footage.removeAttribute('src');
      } else {
        footage.src = `take/${shown.file}`;
        await footage.decode();
      }
    }
    if (state.titleBar !== shownBar && data.windowFrame !== undefined) {
      shownBar = state.titleBar;
      const bar = data.windowFrame.bars[Math.max(state.titleBar, 0)];
      if (bar !== undefined) {
        titleBar.src = `take/${bar.file}`;
        await titleBar.decode();
      }
    }
    zoom.style.transform = `translate(${state.zoom.x}px, ${state.zoom.y}px) scale(${state.zoom.scale})`;
    cursor.style.display = state.cursor === null ? 'none' : 'block';
    if (state.cursor !== null) {
      const cx = studio ? state.cursor.x * state.zoom.scale + state.zoom.x : state.cursor.x;
      const cy = studio ? state.cursor.y * state.zoom.scale + state.zoom.y : state.cursor.y;
      const scaleTransform =
        studio && state.cursor.scale !== undefined ? ` scale(${state.cursor.scale})` : '';
      cursor.style.transform = `translate(${cx}px, ${cy}px)${scaleTransform}`;
      cursor.style.opacity = String(state.cursor.opacity ?? 1);
      for (const drawing of cursor.querySelectorAll<SVGElement>('svg')) {
        const match = studio
          ? drawing.dataset.studioKind === state.cursor.kind
          : drawing.dataset.kind === state.cursor.kind;
        drawing.style.display = match ? 'block' : 'none';
      }
    }
    ripples.replaceChildren(
      ...state.ripples.map((ripple) => {
        const ring = document.createElement('div');
        ring.className = 'ripple';
        const rx = studio ? ripple.x * state.zoom.scale + state.zoom.x : ripple.x;
        const ry = studio ? ripple.y * state.zoom.scale + state.zoom.y : ripple.y;
        place(ring, {
          left: rx - ripple.radius,
          top: ry - ripple.radius,
          width: ripple.radius * 2,
          height: ripple.radius * 2,
        });
        ring.style.opacity = String(ripple.opacity);
        return ring;
      }),
    );
    badges.replaceChildren(
      ...state.badges.map((badge) => {
        const key = document.createElement('div');
        key.className = badge.held ? 'badge held' : 'badge';
        key.textContent = studio ? formatStudioKey(badge.label) : badge.label;
        key.style.opacity = String(badge.opacity);
        return key;
      }),
    );
    const captionText = state.caption?.text ?? '';
    if (captionPill !== null) {
      captionPill.textContent = captionText;
      captionPill.style.display = captionText === '' ? 'none' : 'inline-flex';
    } else {
      caption.textContent = captionText;
    }
    caption.style.opacity = String(state.caption?.opacity ?? 0);
    const activeCallout = state.callout;
    if (activeCallout === undefined || !showCallouts) {
      callout.style.display = 'none';
      callout.style.opacity = '0';
      calloutBackdrop.style.display = 'none';
      calloutBackdrop.style.opacity = '0';
    } else {
      const usesBackdrop =
        activeCallout.surface === 'backdrop' || activeCallout.surface === 'scrim';
      if (usesBackdrop) {
        calloutBackdrop.dataset.surface = activeCallout.surface;
        calloutBackdrop.style.display = 'block';
        calloutBackdrop.style.opacity = String(activeCallout.opacity);
      } else {
        calloutBackdrop.style.display = 'none';
        calloutBackdrop.style.opacity = '0';
      }
      callout.dataset.surface = activeCallout.surface;
      callout.dataset.size = activeCallout.size;
      callout.dataset.position = activeCallout.position;
      callout.dataset.tone = calloutTone;
      callout.style.borderRadius = usesBackdrop ? '0px' : `${String(activeCallout.radius ?? 0)}px`;
      if (activeCallout.image) {
        if (shownCalloutImage !== activeCallout.image) {
          shownCalloutImage = activeCallout.image;
          calloutImage.src = `take/${activeCallout.image}`;
          await calloutImage.decode();
        }
        const imageHeight = activeCallout.imageHeight ?? (usesBackdrop ? 88 : 36);
        calloutImage.style.height = `${String(imageHeight)}px`;
        calloutImage.style.display = 'block';
      } else {
        calloutImage.style.display = 'none';
      }
      calloutEyebrow.textContent = activeCallout.eyebrow ?? '';
      calloutEyebrow.style.display = activeCallout.eyebrow ? 'block' : 'none';
      calloutWordmark.textContent = activeCallout.wordmark ?? '';
      calloutWordmark.style.display = activeCallout.wordmark ? 'block' : 'none';
      calloutTitle.textContent = activeCallout.title ?? '';
      calloutTitle.style.display = activeCallout.title ? 'block' : 'none';
      calloutBody.textContent = activeCallout.body ?? '';
      calloutBody.style.display = activeCallout.body ? 'block' : 'none';
      positionCallout(activeCallout.position, activeCallout.surface);
      callout.style.display = 'flex';
      callout.style.opacity = String(activeCallout.opacity);
    }
    chapter.textContent = state.chapter;
  }

  const nextFrame = (): Promise<number> => new Promise((resolve) => requestAnimationFrame(resolve));
  const seek = async (t: number): Promise<void> => {
    await draw(stateAt(data, Math.min(Math.max(t, 0), data.duration)));
    // One frame for style and layout, and one more for the compositor, as the terminal
    // stage waits.
    await nextFrame();
    await nextFrame();
  };

  const box = (target: Element | Range): Box => {
    const rect = target.getBoundingClientRect();
    return { x: rect.left, y: rect.top, w: rect.width, h: rect.height };
  };
  const describe = (): Drawn => {
    const tip = cursor.style.display === 'none' ? null : box(element('tip'));
    let captionBox: Box | null = null;
    if (captionPill !== null) {
      captionBox = captionPill.textContent === '' ? null : box(captionPill);
    } else if (caption.textContent !== '') {
      const words = document.createRange();
      words.selectNodeContents(caption);
      captionBox = box(words);
    }
    return {
      window: box(content),
      tip: tip === null ? null : { x: tip.x, y: tip.y },
      caption: captionBox,
      badges: [...badges.children].map(box),
    };
  };

  window.stage = {
    size,
    duration: data.duration,
    eventTimes: eventTimes(data, fps),
    seek,
    describe,
  };
  if (!capture) {
    play(data, draw);
  }
  window.stageReady = true;
}

/**
 * Play: the same composite in real time, over and over, with a scrubber to stop on any
 * moment and step through it. Dragging the scrubber pauses the play.
 */
function play(data: StageData, draw: (state: StageState) => Promise<void>): void {
  const button = element('play') as HTMLButtonElement;
  const scrub = element('scrub') as HTMLInputElement;
  const clock = element('clock') as HTMLOutputElement;
  const loop = data.duration + 1;
  scrub.max = String(data.duration);
  let playing = true;
  let origin = performance.now();
  let at = 0;
  let drawing = Promise.resolve();
  const show = (t: number): void => {
    at = Math.min(Math.max(t, 0), data.duration);
    scrub.value = String(at);
    clock.value = `${at.toFixed(2)} s`;
    drawing = drawing.then(() => draw(stateAt(data, at)));
  };
  const setPlaying = (on: boolean): void => {
    playing = on;
    button.textContent = on ? 'Pause' : 'Play';
    origin = performance.now() - at * 1000;
  };
  button.addEventListener('click', () => {
    setPlaying(!playing);
  });
  scrub.addEventListener('input', () => {
    setPlaying(false);
    show(Number(scrub.value));
  });
  const tick = (): void => {
    if (playing) {
      show(((performance.now() - origin) / 1000) % loop);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

main().catch((error: unknown) => {
  window.stageError = error instanceof Error ? error.message : String(error);
  document.body.textContent = window.stageError;
});
