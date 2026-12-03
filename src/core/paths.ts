/**
 * Locations inside the installed package, which vidtk only ever reads.
 *
 * The package root is found by walking up from this module to vidtk's own package.json,
 * so the same code works compiled (dist/src/core/) and run from source by the tests.
 */

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NPM_PACKAGE_NAME } from './package-identity.js';

function packageRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (;;) {
    const manifest = join(dir, 'package.json');
    if (
      existsSync(manifest) &&
      (JSON.parse(readFileSync(manifest, 'utf8')) as { name?: string }).name === NPM_PACKAGE_NAME
    ) {
      return dir;
    }
    const parent = dirname(dir);
    if (parent === dir) {
      throw new Error('vidtk cannot find its own package.json');
    }
    dir = parent;
  }
}

export const PACKAGE_ROOT: string = packageRoot();
export const STAGE_DIR: string = join(PACKAGE_ROOT, 'stage');
export const SKILL_DIR: string = join(PACKAGE_ROOT, 'skills', 'vidtk');
/** The compiled command line, which `take` runs again inside asciinema's PTY. */
export const CLI_MAIN: string = join(PACKAGE_ROOT, 'dist', 'src', 'cli', 'main.js');
