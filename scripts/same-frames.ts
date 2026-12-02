/**
 * The same-frames check: `node dist/scripts/same-frames.js <work-dir>` from a built
 * checkout.
 *
 * It renders the fixture take with this checkout and with the toolkit as it was before
 * vidtk's changes to capture (main at BASELINE, cli-animate driven through
 * playwright-core), in the same Chrome, and requires the frames to match within
 * scripts/compare-frames.ts's tolerance. The baseline is exported with `git archive`
 * (the checkout needs its history) and installed from its own lockfile.
 */

import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../src/core/fsutil.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { gitEnvironment } from '../src/core/tools.js';
import { findChrome } from '../src/render/chrome.js';
import { compare } from './compare-frames.js';
import { fail, run } from './lib/process.js';

export const BASELINE = '248bbeacf499e83bc08caf0a63c51cf3114613c5';

async function main(args: string[]): Promise<void> {
  const work = args[0];
  if (work === undefined) {
    throw new Error('usage: same-frames <work-dir>');
  }
  const cast = join(PACKAGE_ROOT, 'tests', 'fixtures', 'same-frames', 'take.cast');
  mkdirSync(work, { recursive: true });
  // Both toolkits must film in the same Chrome: the baseline launches only what
  // CHROME_PATH names, so name the one this checkout would find.
  const chrome = findChrome();
  if (chrome === undefined) {
    throw new Error('no Chrome found; set CHROME_PATH');
  }
  process.stdout.write(`same-frames: Chrome at ${chrome}\n`);
  const env = { ...process.env, CHROME_PATH: chrome };
  const render = (root: string, out: string): void => {
    run(
      'node',
      [
        join(root, 'dist/src/cli/main.js'),
        'render',
        cast,
        '--profile',
        'master',
        '--fps',
        '30',
        '-o',
        out,
        '--quiet',
      ],
      { cwd: root, env },
    );
  };
  render(PACKAGE_ROOT, join(work, 'new.mp4'));

  const baseline = join(work, 'baseline');
  rmSync(baseline, { recursive: true, force: true });
  mkdirSync(baseline);
  const archive = join(work, 'baseline.tar');
  run('git', ['-C', PACKAGE_ROOT, 'archive', '--format=tar', '-o', archive, BASELINE], {
    env: gitEnvironment(),
  });
  run('tar', ['-xf', archive, '-C', baseline]);
  run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: baseline, env });
  run('npm', ['run', 'build'], { cwd: baseline, env });
  run('node', ['dist/src/cli/main.js', 'fonts', '--quiet'], { cwd: baseline, env });
  render(baseline, join(work, 'old.mp4'));

  const summary = await compare(join(work, 'old.mp4'), join(work, 'new.mp4'));
  // The whole summary is kept beside the renders; the log shows the first 20 differences.
  writeJsonAtomic(join(work, 'summary.json'), summary);
  const shown = { ...summary, beyond_tolerance: summary.beyond_tolerance.slice(0, 20) };
  process.stdout.write(`${JSON.stringify(shown, null, 2)}\n`);
  if (!summary.ok) {
    throw new Error('the frames differ beyond the tolerance');
  }
}

if (process.argv[1]?.endsWith('same-frames.js')) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    fail('same-frames', error);
  });
}
