/**
 * The packed-package check: `node dist/scripts/check-package.js [--tarball <path>]` from
 * a built checkout. It packs the checkout, or checks the release's tarball.
 *
 * vidtk exposes no library: `exports` names only package.json, and the bin runs by path.
 * So instead of publint's library checks, this checks what a user installs:
 *
 * - The tarball holds one compiled module for each source module and nothing else under
 *   dist/, every tracked file under the other `files` entries, and npm's own README,
 *   LICENSE, and package.json: no tests, scripts, or TypeScript sources.
 * - The bin is packed and starts with a Node shebang.
 * - Installed from the tarball into an empty prefix, the bin prints the manifest's version
 *   and its help, package.json is importable, and a module path is not (exports holds).
 */

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { NPM_PACKAGE_NAME } from '../src/core/package-identity.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { gitEnvironment } from '../src/core/tools.js';
import { fail, output, run } from './lib/process.js';

/** The files npm packs whatever `files` says. */
const ALWAYS = ['LICENSE', 'README.md', 'package.json'];

interface Manifest {
  version: string;
  files: string[];
  bin: Record<string, string>;
}

/** Why a packed file list is wrong; empty when it is right. */
export function packProblems(
  packed: string[],
  manifest: Pick<Manifest, 'files' | 'bin'>,
  tracked: string[],
): string[] {
  const expected = new Set(ALWAYS);
  for (const entry of manifest.files) {
    if (entry === 'dist/src') {
      tracked
        .filter((path) => /^src\/.*\.c?ts$/.test(path) && !path.endsWith('.d.ts'))
        .forEach((path) =>
          expected.add(`dist/${path.replace(/\.ts$/, '.js').replace(/\.cts$/, '.cjs')}`),
        );
    } else {
      const under = tracked.filter((path) => path === entry || path.startsWith(`${entry}/`));
      if (under.length === 0) {
        expected.add(`${entry} (a files entry that matches no tracked file)`);
      }
      under.forEach((path) => expected.add(path));
    }
  }
  const have = new Set(packed);
  const problems = [
    ...[...expected].filter((path) => !have.has(path)).map((path) => `not packed: ${path}`),
    ...packed
      .filter((path) => !expected.has(path))
      .map((path) => `packed but not expected: ${path}`),
  ];
  for (const bin of Object.values(manifest.bin)) {
    if (!have.has(bin.replace(/^\.\//, ''))) {
      problems.push(`the bin ${bin} is not packed`);
    }
  }
  return problems.sort();
}

/** The tarball to check: the one given with --tarball, or a fresh pack into `work`. */
function tarballFor(args: string[], work: string): string {
  const at = args.indexOf('--tarball');
  const given = at >= 0 ? args[at + 1] : undefined;
  if (given !== undefined) {
    return resolve(given);
  }
  const [packed] = JSON.parse(
    output('npm', ['pack', '--json', '--pack-destination', work], { cwd: PACKAGE_ROOT }),
  ) as { filename: string }[];
  if (packed === undefined) {
    throw new Error('npm pack reported no package');
  }
  return join(work, packed.filename);
}

function main(args: string[]): void {
  const manifest = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as Manifest;
  const tracked = output('git', ['-C', PACKAGE_ROOT, 'ls-files'], { env: gitEnvironment() })
    .split('\n')
    .filter((line) => line !== '');
  const work = mkdtempSync(join(tmpdir(), 'vidtk-check-package-'));
  try {
    const tarball = tarballFor(args, work);
    // What the tarball holds, read from the tarball itself.
    const files = output('tar', ['-tzf', tarball])
      .split('\n')
      .filter((line) => line !== '' && !line.endsWith('/'))
      .map((line) => line.replace(/^package\//, ''));
    const problems = packProblems(files, manifest, tracked);
    if (problems.length > 0) {
      throw new Error(`the packed file list is wrong:\n  ${problems.join('\n  ')}`);
    }

    const prefix = join(work, 'prefix');
    run('npm', [
      'install',
      '--prefix',
      prefix,
      '--no-save',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      tarball,
    ]);
    for (const bin of Object.values(manifest.bin)) {
      const first = readFileSync(join(prefix, 'node_modules', NPM_PACKAGE_NAME, bin), 'utf8').split(
        '\n',
      )[0];
      if (first !== '#!/usr/bin/env node') {
        throw new Error(`the bin ${bin} starts with ${JSON.stringify(first)}, not a Node shebang`);
      }
    }
    const bin = join(prefix, 'node_modules', '.bin', 'vidtk');
    const version = output(bin, ['--version']).trim();
    if (version !== manifest.version) {
      throw new Error(`the installed bin prints ${version}, not ${manifest.version}`);
    }
    output(bin, ['--help']);
    const probe = (specifier: string): string =>
      output(
        'node',
        [
          '--input-type=module',
          '-e',
          `import(${JSON.stringify(specifier)}, { with: { type: 'json' } }).then(() => console.log('ok'), (e) => console.log(e.code))`,
        ],
        {
          cwd: prefix,
        },
      ).trim();
    if (probe(`${NPM_PACKAGE_NAME}/package.json`) !== 'ok') {
      throw new Error(`${NPM_PACKAGE_NAME}/package.json is not importable from an install`);
    }
    const hidden = probe(`${NPM_PACKAGE_NAME}/dist/src/core/paths.js`);
    if (hidden !== 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
      throw new Error(
        `a module path is importable from an install (${hidden}); exports must hide it`,
      );
    }
    process.stdout.write(
      `check-package: ok (${basename(tarball)}, ${files.length} files, bin ${version})\n`,
    );
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

if (process.argv[1]?.endsWith('check-package.js')) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    fail('check-package', error);
  }
}
