/**
 * The zero-install check: `node dist/scripts/zero-install.js [--tarball <path>] [--gui]`
 * from a built checkout.
 *
 * It packs the checkout (or takes the release's tarball) and runs the tarball the way a
 * user runs a release, `npx vidtk-cli@<version>`, with an empty HOME and the installed
 * package made read-only, which proves vidtk writes nothing into its own install
 * directory. It runs `--version`, then `doctor` and a terminal `make` of
 * examples/terminal/hello.yaml, checking the outputs and the cached fonts; or, with
 * `--gui`, a GUI `make` of examples/chrome/ at scale 1, which proves the package ships
 * the GUI stage (tests/gui-e2e.test.ts films the same example at the default scale). Last,
 * it checks that the installed package is byte for byte what npx installed.
 */

import { createHash } from 'node:crypto';
import {
  accessSync,
  constants,
  chmodSync,
  copyFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { NPM_PACKAGE_NAME } from '../src/core/package-identity.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { fail, output, run } from './lib/process.js';

/** Every path under `root`, sorted, directories included. */
export function walk(root: string): string[] {
  const found: string[] = [];
  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      found.push(path);
      if (entry.isDirectory()) {
        visit(path);
      }
    }
  };
  visit(root);
  return found.sort();
}

/** One digest of every name under `root` and every file's bytes. */
export function listing(root: string): string {
  const hash = createHash('sha256');
  for (const path of walk(root)) {
    hash.update(`${relative(root, path)}\n`);
    if (statSync(path).isFile()) {
      hash.update(readFileSync(path));
    }
  }
  return hash.digest('hex');
}

/** Clear the write bits of everything under `root`, or restore the owner's. */
export function setWritable(root: string, writable: boolean): void {
  for (const path of [root, ...walk(root)]) {
    const mode = statSync(path).mode & 0o7777;
    chmodSync(path, writable ? mode | 0o200 : mode & ~0o222);
  }
}

/** The installed package npx put under `home`'s npx cache. */
export function installedPackage(home: string): string {
  const npx = join(home, '.npm', '_npx');
  const found = walk(npx).find(
    (path) => basename(path) === NPM_PACKAGE_NAME && basename(dirname(path)) === 'node_modules',
  );
  if (found === undefined) {
    throw new Error(`npx installed no ${NPM_PACKAGE_NAME} under ${npx}`);
  }
  return found;
}

function requireFiles(dir: string, names: string[]): void {
  for (const name of names) {
    const path = join(dir, name);
    if (statSync(path, { throwIfNoEntry: false })?.isFile() !== true || statSync(path).size === 0) {
      throw new Error(`${path} is missing or empty`);
    }
  }
}

function main(args: string[]): void {
  const given = args.includes('--tarball') ? args[args.indexOf('--tarball') + 1] : undefined;
  const gui = args.includes('--gui');
  const work = mkdtempSync(join(tmpdir(), 'vidtk-zero-install-'));
  try {
    const tarball =
      given === undefined
        ? join(
            work,
            (
              JSON.parse(
                output('npm', ['pack', '--json', '--pack-destination', work], {
                  cwd: PACKAGE_ROOT,
                }),
              ) as { filename: string }[]
            )[0]!.filename,
          )
        : resolve(given);
    const home = join(work, 'home');
    mkdirSync(home);
    // An empty HOME, and nothing that would point vidtk or npm at another cache.
    const redirects = ['XDG_CACHE_HOME', 'VIDTK_CACHE_DIR', 'npm_config_cache', 'NPM_CONFIG_CACHE'];
    const env: NodeJS.ProcessEnv = {
      ...Object.fromEntries(
        Object.entries(process.env).filter(([name]) => !redirects.includes(name)),
      ),
      HOME: home,
    };
    const options = { cwd: work, env };

    // npx installs the tarball into its cache and runs its bin. A registry version is then
    // reused from that cache, but a tarball is reinstalled on every call, so later calls
    // run the bin npx installed, as npx does on a cache hit.
    run('npx', ['--yes', '--package', tarball, '--', 'vidtk', '--version'], options);
    const pkg = installedPackage(home);
    const vidtk = join(pkg, '..', '.bin', 'vidtk');
    setWritable(pkg, false);
    const before = listing(pkg);

    const cache =
      process.platform === 'darwin'
        ? join(home, 'Library', 'Caches', 'vidtk')
        : join(home, '.cache', 'vidtk');
    if (gui) {
      cpSync(join(PACKAGE_ROOT, 'examples', 'chrome'), join(work, 'example'), { recursive: true });
      run(vidtk, ['make', 'example/tour.yaml', '--out', 'out', '--set', 'video.scale=1'], options);
      run(
        vidtk,
        ['calibrate', 'example/tour.yaml', '--out', 'out/calibration', '--set', 'video.scale=1'],
        options,
      );
      run(
        vidtk,
        ['audit', 'out/tour.take', '--calibration', 'out/calibration/calibration.json'],
        options,
      );
      run(vidtk, ['calibrate', '--from', 'out/calibration', '--json'], options);
      run(vidtk, ['skill', 'install', '--user'], options);
      requireFiles(home, ['.agents/skills/vidtk/SKILL.md']);
      requireFiles(join(work, 'out'), [
        'calibration/calibration.json',
        'calibration/control.take/receipt.json',
        'tour.take/metrics.json',
        'tour.take/track.jsonl',
        'tour.take/receipt.json',
        'tour.master.mp4',
        'tour.composite.jsonl',
        'tour.mp4',
        'tour.mp4.json',
      ]);
    } else {
      run(vidtk, ['doctor'], options);
      copyFileSync(
        join(PACKAGE_ROOT, 'examples', 'terminal', 'hello.yaml'),
        join(work, 'demo.yaml'),
      );
      run(vidtk, ['make', 'demo.yaml', '--out', 'out', '--gif', '--fps', '30'], options);
      requireFiles(join(work, 'out'), [
        'demo.cast',
        'demo.receipt.json',
        'demo.master.mp4',
        'demo.mp4',
        'demo.mp4.json',
        'demo.gif',
        'demo.gif.json',
      ]);
      if (!walk(join(cache, 'fonts')).some((path) => path.endsWith('.woff2'))) {
        throw new Error(`no fonts in ${cache}`);
      }
    }
    if (!gui && process.platform === 'darwin') {
      const binary = output(
        'node',
        [
          '--input-type=module',
          '-e',
          'import { pathToFileURL } from "node:url"; const { buildHost } = await import(pathToFileURL(process.argv[1])); process.stdout.write(await buildHost());',
          join(pkg, 'dist', 'src', 'backends', 'macos', 'build.js'),
        ],
        options,
      ).trim();
      if (!binary.startsWith(join(cache, 'macos-host') + '/')) {
        throw new Error(`the installed host built outside its cache: ${binary}`);
      }
      accessSync(binary, constants.X_OK);
    }
    if (listing(pkg) !== before) {
      throw new Error('the installed package changed');
    }
    process.stdout.write(
      `zero-install${gui ? ' --gui' : ''}: ok (${basename(tarball)}, package read-only, cache in ${cache})\n`,
    );
  } finally {
    setWritable(work, true);
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith('zero-install.js')) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    fail('zero-install', error);
  }
}
