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
  eventTimes,
  marginOf,
  type StageData,
  type StageState,
  stageSize,
  stateAt,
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

/**
 * Where each cursor's hot spot is inside its drawing, in CSS pixels at the drawn size: the
 * arrow's tip, the hand's fingertip, and the middle of the I-beam.
 */
const HOT_SPOTS = { arrow: [1.4, 1.3], hand: [11.1, 1.3], text: [7, 13] } as const;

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

async function main(): Promise<void> {
  const query = new URLSearchParams(location.search);
  const capture = query.get('mode') === 'capture';
  const fps = Number(query.get('fps') ?? 60);
  // A still: the window alone, with no overlay, on a transparent background.
  const still = query.get('still') === '1';

  const data = (await (await fetch('take/stage.json')).json()) as StageData;
  const { width, height } = data.window;
  const { top, side, bottom } = marginOf(data, { still });
  const size = stageSize(data, { still });
  const root = document.documentElement;
  root.classList.toggle('still', still);
  // No text overlays: the window alone, edge to edge (stage/gui.html, `html.bare`).
  root.classList.toggle('bare', !still && !data.overlays);
  root.classList.toggle('play', !capture);
  // The window's title bar, when the frame is drawn, sits above the content.
  const inset = data.windowFrame?.top ?? 0;

  const stage = element('stage');
  const frame = element('window');
  const content = element('content');
  const titleBar = element('title-bar') as HTMLImageElement;
  const zoom = element('zoom');
  const footage = element('footage') as HTMLImageElement;
  const ripples = element('ripples');
  const cursor = element('cursor');
  const badges = element('badges');
  const caption = element('caption');
  const chapter = element('chapter');
  const title = element('title');
  place(stage, size);
  place(frame, { left: side, top, width, height: height + inset });
  place(content, { top: inset, width, height });
  place(titleBar, { width, height: inset });
  frame.classList.toggle('framed', data.windowFrame !== undefined);
  place(footage, { width, height });
  place(chapter, { left: side + 4, height: top });
  place(title, { right: side + 4, height: top });
  place(badges, { left: side + 4, bottom: 0, height: bottom });
  // The caption has the band's middle; the badges keep its left end.
  place(caption, { left: side + 180, right: side + 180, bottom: 0, height: bottom });
  title.textContent = data.title;
  for (const [kind, [x, y]] of Object.entries(HOT_SPOTS)) {
    const drawing = cursor.querySelector<SVGElement>(`[data-kind="${kind}"]`);
    if (drawing !== null) {
      place(drawing, { left: -x, top: -y });
    }
  }

  let shownFrame = -2;
  let shownBar = -2;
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
      cursor.style.transform = `translate(${state.cursor.x}px, ${state.cursor.y}px)`;
      for (const drawing of cursor.querySelectorAll<SVGElement>('svg')) {
        drawing.style.display = drawing.dataset.kind === state.cursor.kind ? 'block' : 'none';
      }
    }
    ripples.replaceChildren(
      ...state.ripples.map((ripple) => {
        const ring = document.createElement('div');
        ring.className = 'ripple';
        place(ring, {
          left: ripple.x - ripple.radius,
          top: ripple.y - ripple.radius,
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
        key.className = 'badge';
        key.textContent = badge.label;
        key.style.opacity = String(badge.opacity);
        return key;
      }),
    );
    caption.textContent = state.caption?.text ?? '';
    caption.style.opacity = String(state.caption?.opacity ?? 0);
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
    const words = document.createRange();
    words.selectNodeContents(caption);
    return {
      window: box(content),
      tip: tip === null ? null : { x: tip.x, y: tip.y },
      caption: caption.textContent === '' ? null : box(words),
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
