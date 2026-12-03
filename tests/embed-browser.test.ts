/**
 * The embed `vidtk embed` writes, rendered in real browsers against files served with
 * a release asset's headers (`tests/fixtures/publish/asset-server.mjs`): which `<picture>` source
 * each browser chooses with and without `prefers-reduced-motion: reduce`, and whether the
 * WebP and the GIF decode and animate although they arrive as `application/octet-stream`
 * attachments. Chrome runs headless through the DevTools Protocol; WebKit, Safari's
 * engine, runs on macOS through `scripts/webkit-report.swift`.
 *
 * Opt-in, as the e2e test is: `npm run e2e` sets VIDTK_E2E=1. The fixtures were made with
 * ffmpeg: two 64×48 frames, red then blue, 400 ms each, as a lossless animated WebP and a
 * GIF, and a lime still PNG.
 */

import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { type ChromePage, findChrome, launchChrome } from '../src/render/chrome.js';
import { type AssetServer, startAssetServer } from './fixtures/publish/asset-server.mjs';
import {
  chromeExpression,
  fixtureColor,
  type PageReport,
  picturePage,
  REPORT_SCRIPT,
  SAMPLE_EVERY_MS,
  SAMPLES,
} from './harness/picture-page.js';
import { writeFixtureSet } from './harness/fixture-set.js';
import { firstPixel } from './harness/png-pixel.js';

const enabled = process.env.VIDTK_E2E === '1';
const WEBKIT_REPORT = join(import.meta.dirname, '..', 'scripts', 'webkit-report.swift');

/** A report, and the fixture colours sampled at each image's centre, by image id. */
interface Seen {
  report: PageReport;
  colors: Map<string, string[]>;
}

const image = (seen: Seen, id: string): PageReport['images'][number] & { colors: string[] } => {
  const found = seen.report.images.find((i) => i.id === id);
  assert.ok(found, `no image ${id}`);
  return { ...found, colors: seen.colors.get(id) ?? [] };
};

/** The distinct fixture colours of one image's samples, sorted. */
const distinct = (samples: string[]): string[] =>
  [...new Set(samples.map((rgb) => fixtureColor(rgb.split(',').map(Number))))].sort();

/** The bare WebP and GIF decode at 64 px wide and show both frames. */
function assertBareImagesAnimate(seen: Seen): void {
  for (const id of ['bare-webp', 'bare-gif']) {
    const shown = image(seen, id);
    assert.equal(shown.naturalWidth, 64, `${id} did not decode: ${JSON.stringify(shown)}`);
    assert.deepEqual(shown.colors, ['blue', 'red'], `${id} did not animate`);
  }
}

// A raise scoped to this file: it launches Chrome and WebKit. The CI step that runs it with
// e2e.test.ts took at most 81 s on macOS (run 46962073617, 2026-12-02).
describe.skipIf(!enabled)('the embed in real browsers (VIDTK_E2E=1)', { timeout: 20_000 }, () => {
  let server: AssetServer;
  let url: string;
  let hosted: string;
  let names: { webp: string; still: string };
  beforeAll(async () => {
    hosted = mkdtempSync(join(tmpdir(), 'vidtk-embed-'));
    const { manifest } = writeFixtureSet(hosted);
    names = { webp: manifest.assets.webp.name, still: manifest.assets.still.name };
    server = await startAssetServer(hosted);
    server.page('/embed.html', picturePage(server.base, manifest));
    url = `${server.base}/embed.html`;
  });
  afterAll(async () => {
    await server.close();
    rmSync(hosted, { recursive: true, force: true });
  });

  describe('Chrome', () => {
    let page: ChromePage;
    beforeAll(async () => {
      const chrome = findChrome();
      assert.ok(chrome, 'no Chrome: set CHROME_PATH');
      page = await launchChrome(chrome);
      await page.send('Emulation.setDeviceMetricsOverride', {
        width: 1000,
        height: 1400,
        deviceScaleFactor: 1,
        mobile: false,
      });
    }, 60_000);
    afterAll(async () => {
      await page.close();
    });

    async function show(motion: 'reduce' | 'no-preference'): Promise<Seen> {
      await page.send('Emulation.setEmulatedMedia', {
        features: [{ name: 'prefers-reduced-motion', value: motion }],
      });
      await page.send('Page.navigate', { url: `${url}?${motion}` });
      await page.evaluate(
        `new Promise((resolve) => { const done = () => document.readyState === 'complete' && location.search === '?${motion}'; const poll = () => done() ? resolve(true) : setTimeout(poll, 20); poll(); })`,
      );
      const report = await page.evaluate<PageReport>(chromeExpression(), 20_000);
      const samples = new Map<string, string[]>();
      for (let k = 0; k < SAMPLES; k++) {
        for (const { id, x, y } of report.images) {
          const shot = await page.send('Page.captureScreenshot', {
            format: 'png',
            clip: { x, y, width: 1, height: 1, scale: 1 },
          });
          const rgb = firstPixel(Buffer.from(shot.data as string, 'base64')).join(',');
          samples.set(id, [...(samples.get(id) ?? []), rgb]);
        }
        await new Promise((resolve) => setTimeout(resolve, SAMPLE_EVERY_MS));
      }
      return {
        report,
        colors: new Map([...samples].map(([id, rgbs]) => [id, distinct(rgbs)])),
      };
    }

    it('shows the WebP, animated, to a reader with no motion preference', async () => {
      const seen = await show('no-preference');
      assert.equal(seen.report.reducedMotion, false);
      const picture = image(seen, 'picture');
      assert.ok(
        picture.currentSrc.endsWith(`/releases/download/v1.0.0/${names.webp}`),
        picture.currentSrc,
      );
      assert.equal(picture.naturalWidth, 64);
      assert.deepEqual(picture.colors, ['blue', 'red'], 'the WebP did not animate');
      assertBareImagesAnimate(seen);
    }, 60_000);

    it('shows the still to a reader who prefers reduced motion', async () => {
      const seen = await show('reduce');
      assert.equal(seen.report.reducedMotion, true);
      const picture = image(seen, 'picture');
      assert.ok(
        picture.currentSrc.endsWith(`/releases/download/v1.0.0/${names.still}`),
        picture.currentSrc,
      );
      assert.deepEqual(picture.colors, ['lime']);
    }, 60_000);
  });

  describe.skipIf(process.platform !== 'darwin')('WebKit', () => {
    // WKWebView takes prefers-reduced-motion from the system's setting, which the test
    // cannot change: the macos-latest runner had it on (2026-12-02, run 46959031428). So
    // the picture is checked for the branch the system chose; Chrome checks both.
    it('decodes and animates the octet-stream WebP and GIF, and the picture follows the system', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'vidtk-webkit-'));
      try {
        const script = join(dir, 'report.js');
        writeFileSync(script, REPORT_SCRIPT);
        // Asynchronously: the asset server runs in this process, and must answer WebKit.
        const run = await promisify(execFile)(
          'swift',
          [WEBKIT_REPORT, url, script, String(SAMPLES), String(SAMPLE_EVERY_MS)],
          { encoding: 'utf8', timeout: 180_000 },
        );
        const output = JSON.parse(run.stdout) as {
          report: PageReport;
          samples: Record<string, string[]>;
        };
        const seen: Seen = {
          report: output.report,
          colors: new Map(Object.entries(output.samples).map(([id, rgbs]) => [id, distinct(rgbs)])),
        };
        const picture = image(seen, 'picture');
        if (seen.report.reducedMotion) {
          assert.ok(
            picture.currentSrc.endsWith(`/releases/download/v1.0.0/${names.still}`),
            picture.currentSrc,
          );
          assert.deepEqual(picture.colors, ['lime']);
        } else {
          assert.ok(
            picture.currentSrc.endsWith(`/releases/download/v1.0.0/${names.webp}`),
            picture.currentSrc,
          );
          assert.equal(picture.naturalWidth, 64);
          assert.deepEqual(picture.colors, ['blue', 'red'], 'the WebP did not animate');
        }
        assertBareImagesAnimate(seen);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }, 200_000);
  });
});
