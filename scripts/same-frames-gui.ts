/**
 * The GUI same-frames check's renders: one fixture take drawn by gui-demo's stage, the code
 * vidtk's GUI stage was ported from, and by vidtk's own, through the same capture loop in
 * the same Chrome, and requires the two masters to match within `scripts/compare-frames.ts`'s
 * tolerance.
 *
 *   node dist/scripts/same-frames-gui.js <work-dir> [take-dir]
 *
 * The take is tests/fixtures/same-frames-gui/take unless another is named, such as a framed
 * macOS take, whose title-bar stills the fixture (a Chrome take) does not exercise.
 * The baseline is tests/fixtures/same-frames-gui/gui-demo: gui-demo's stage page and the
 * composition it draws from, copied unchanged from an export of Metabrowser's
 * `explorations/gui-demo`, with the digest of each file in baseline.json. Each side composes
 * the take with its own code and draws it with its own page, so a change to either that
 * alters a frame shows. Writes `<work-dir>/old.mp4` and `<work-dir>/new.mp4`, and
 * `<work-dir>/again.mp4`, vidtk's stage drawn a second time: when the stages differ, the
 * log also compares the two draws of vidtk's, which tells a difference between the stages
 * from one between two draws in this Chrome. Writes the comparison to
 * `<work-dir>/summary.json`. Exits 1 when the baseline is not the copy its digests name,
 * or when the frames differ beyond the tolerance.
 */

import { createHash } from 'node:crypto';
import { cpSync, createReadStream, existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { writeFileAtomic, writeJsonAtomic } from '../src/core/fsutil.js';
import { captureStage, renderGuiMaster } from '../src/render/gui.js';
import { compare } from './compare-frames.js';
import { fail } from './lib/process.js';

const FIXTURE = resolve(import.meta.dirname, '..', '..', 'tests', 'fixtures', 'same-frames-gui');
const BASELINE = join(FIXTURE, 'gui-demo');
/** The terminal same-frames check's rate: enough frames to catch a change, quick to render. */
const FPS = 30;
const HOLD_END = 0.5;

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.jpg': 'image/jpeg',
  '.png': 'image/png',
};

interface Baseline {
  source: string;
  files: Record<string, string>;
}

/** Refuse a baseline that is not the copy its digests name. */
function checkBaseline(): void {
  const baseline = JSON.parse(readFileSync(join(BASELINE, 'baseline.json'), 'utf8')) as Baseline;
  for (const [file, digest] of Object.entries(baseline.files)) {
    const actual = createHash('sha256')
      .update(readFileSync(join(BASELINE, file)))
      .digest('hex');
    if (actual !== digest) {
      throw new Error(`${file} is not the copy of ${baseline.source} that baseline.json names`);
    }
  }
}

/** Serve gui-demo's stage as its render.mjs did: the take, its core, and its stage page. */
function serveBaseline(takeDir: string): Promise<{ url: string; close(): Promise<void> }> {
  const roots: [string, string][] = [
    ['/take/', takeDir],
    ['/core/', join(BASELINE, 'core')],
    ['/', join(BASELINE, 'stage')],
  ];
  const server = createServer((request, response) => {
    const asked = decodeURIComponent(new URL(request.url ?? '/', 'http://stage').pathname);
    const [prefix, root] = roots.find(([start]) => asked.startsWith(start)) ?? roots[2]!;
    const file = normalize(join(root, asked.slice(prefix.length)));
    if (!file.startsWith(root + sep) || !existsSync(file) || !statSync(file).isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    createReadStream(file).pipe(response);
  });
  return new Promise((ready) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : 0;
      ready({
        url: `http://127.0.0.1:${String(port)}`,
        close: () =>
          new Promise((closed) => {
            server.close(() => {
              closed();
            });
          }),
      });
    });
  });
}

interface OldCore {
  composeStage: (takeDir: string, options?: object) => { window: { scale: number } };
  stageSize: (stage: unknown) => { width: number; height: number };
}

async function main(args: string[]): Promise<void> {
  const work = args[0];
  if (work === undefined) {
    throw new Error('usage: same-frames-gui <work-dir> [take-dir]');
  }
  const source = args[1] === undefined ? join(FIXTURE, 'take') : resolve(args[1]);
  checkBaseline();
  mkdirSync(work, { recursive: true });
  // Each side composes its own copy of the take, so neither reads what the other wrote.
  const oldTake = join(work, 'old.take');
  const newTake = join(work, 'new.take');
  const againTake = join(work, 'again.take');
  for (const copy of [oldTake, newTake, againTake]) {
    cpSync(source, copy, { recursive: true });
  }

  const { composeStage } = (await import(
    pathToFileURL(join(BASELINE, 'core', 'composition.mjs')).href
  )) as OldCore;
  const { stageSize } = (await import(
    pathToFileURL(join(BASELINE, 'core', 'overlays.mjs')).href
  )) as OldCore;
  const data = composeStage(oldTake);
  writeFileAtomic(join(oldTake, 'stage.json'), `${JSON.stringify(data)}\n`);
  const server = await serveBaseline(oldTake);
  try {
    const { capture } = await captureStage(
      `${server.url}/stage.html?mode=capture&fps=${String(FPS)}`,
      join(work, 'old.mp4'),
      { size: stageSize(data), scale: data.window.scale, fps: FPS, holdEnd: HOLD_END },
    );
    process.stderr.write(
      `same-frames-gui: gui-demo's stage drew ${String(capture.frames)} frames\n`,
    );
  } finally {
    await server.close();
  }

  for (const [take, video] of [
    [newTake, 'new.mp4'],
    [againTake, 'again.mp4'],
  ] as const) {
    const { capture } = await renderGuiMaster(take, join(work, video), {
      fps: FPS,
      holdEnd: HOLD_END,
      compose: {},
    });
    process.stderr.write(
      `same-frames-gui: vidtk's stage drew ${String(capture.frames)} frames (${video})\n`,
    );
  }

  const summary = await compare(join(work, 'old.mp4'), join(work, 'new.mp4'));
  // The whole summary is kept beside the renders; the log shows the first 20 differences.
  writeJsonAtomic(join(work, 'summary.json'), summary);
  const shown = { ...summary, beyond_tolerance: summary.beyond_tolerance.slice(0, 20) };
  process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`);
  if (!summary.ok) {
    // Not the check: vidtk's stage against itself, so the log shows this Chrome's own noise.
    const again = await compare(join(work, 'new.mp4'), join(work, 'again.mp4'));
    process.stdout.write(
      `same-frames-gui: vidtk's stage drawn twice, for comparison:\n${JSON.stringify(
        { ...again, beyond_tolerance: again.beyond_tolerance.slice(0, 20) },
        null,
        2,
      )}\n`,
    );
    throw new Error("the frames differ from gui-demo's stage beyond the tolerance");
  }
}

if (process.argv[1]?.endsWith('same-frames-gui.js')) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    fail('same-frames-gui', error);
  });
}
