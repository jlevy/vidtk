/**
 * A page holding exactly the embed `vidtk embed` writes for a set served as a GitHub
 * release's assets from the local asset server, plus the WebP and the GIF bare in
 * `<img>`; and the script that reports, for each image, the source the browser chose and
 * whether it animates.
 *
 * The script is an async function body, so WebKit's `callAsyncJavaScript` runs it as it
 * is and Chrome runs it wrapped (`chromeExpression`).
 */

import type { Manifest } from '../../src/publish/manifest.js';
import { memberUrl } from '../../src/publish/manifest.js';
import { embedBlock } from '../../src/publish/readme.js';

/** The release download URL the page's set is served from, on the asset server `base`. */
export const pageBaseUrl = (base: string): string => `${base}/owner/demo/releases/download/v1.0.0/`;

/** The page's HTML for `manifest`'s set, served from the asset server `base`. */
export function picturePage(base: string, manifest: Manifest): string {
  const baseUrl = pageBaseUrl(base);
  const embed = embedBlock(
    { manifest, baseUrl, marker: 'vidtk:demo' },
    { alt: 'demo: a first look', width: 800, linkText: 'Watch the demo as an MP4 video' },
  );
  return [
    '<!doctype html>',
    '<meta charset="utf-8">',
    '<title>embed</title>',
    '<body style="margin: 0">',
    `<img id="bare-webp" src="${memberUrl(baseUrl, manifest.assets.webp.name)}" alt="">`,
    `<img id="bare-gif" src="${memberUrl(baseUrl, manifest.assets.gif!.name)}" alt="">`,
    embed,
    '</body>',
  ].join('\n');
}

/** What the script reports for one image. */
export interface ImageReport {
  /** `bare-webp`, `bare-gif`, or `picture` for the embed's `<img>`. */
  id: string;
  /** The URL the browser chose, before any redirect. */
  currentSrc: string;
  /** 0 when the image did not decode. */
  naturalWidth: number;
  /** The image's centre, in CSS pixels from the viewport's corner. */
  x: number;
  y: number;
}

export interface PageReport {
  /** Whether `(prefers-reduced-motion: reduce)` matched in the page. */
  reducedMotion: boolean;
  userAgent: string;
  images: ImageReport[];
}

/**
 * The report's async function body. A canvas cannot tell whether an image animates (it
 * draws an animated image's first frame), so each engine's driver samples the screen at
 * each image's centre instead.
 */
export const REPORT_SCRIPT = `
const images = [...document.images];
const decoded = Promise.all(images.map((image) => image.decode().catch(() => null)));
await Promise.race([decoded, new Promise((resolve) => setTimeout(resolve, 5000))]);
return {
  reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
  userAgent: navigator.userAgent,
  images: images.map((image) => {
    const box = image.getBoundingClientRect();
    return {
      id: image.id || 'picture',
      currentSrc: image.currentSrc,
      naturalWidth: image.naturalWidth,
      x: Math.round(box.left + box.width / 2),
      y: Math.round(box.top + box.height / 2),
    };
  }),
};
`;

/** `REPORT_SCRIPT` as an expression Chrome's `Runtime.evaluate` awaits. */
export const chromeExpression = (): string => `(async () => {${REPORT_SCRIPT}})()`;

/** How often, and how many times, a driver samples each image's centre. */
export const SAMPLE_EVERY_MS = 100;
export const SAMPLES = 15;

/**
 * The fixture colour an RGB sample shows: the frames are red and blue and the still is
 * lime. A sample is classed by its one strong channel, since a screen's colour space can
 * move the others (WebKit's snapshot of sRGB red reads about 255,38,0).
 */
export function fixtureColor([r = 0, g = 0, b = 0]: readonly number[]):
  'red' | 'blue' | 'lime' | 'other' {
  const strong = (v: number): boolean => v >= 200;
  const weak = (v: number): boolean => v <= 100;
  if (strong(r) && weak(g) && weak(b)) {
    return 'red';
  }
  if (strong(b) && weak(r) && weak(g)) {
    return 'blue';
  }
  if (strong(g) && weak(r) && weak(b)) {
    return 'lime';
  }
  return 'other';
}
