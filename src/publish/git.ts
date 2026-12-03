/** The repository a demo is published from: its root, and the files Git tracks in it. */

import { spawnSync } from '../core/commands.js';
import { CliError, EXIT_USAGE } from '../core/errors.js';
import { gitEnvironment } from '../core/tools.js';

/** Git in `dir`, with `gitEnvironment()`. */
function git(dir: string, args: string[]): { status: number | null; stdout: string } {
  const result = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env: gitEnvironment(),
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    throw new CliError(`cannot run git: ${result.error.message}: install Git`, EXIT_USAGE, {
      cause: result.error,
    });
  }
  return { status: result.status, stdout: result.stdout };
}

/** The root of the Git repository holding `dir`, or null when no repository holds it. */
export function findRepositoryRoot(dir: string): string | null {
  const result = git(dir, ['rev-parse', '--show-toplevel']);
  return result.status === 0 ? result.stdout.trim() : null;
}

/** The root of the Git repository holding `dir`; declarations and READMEs are relative to it. */
export function repositoryRoot(dir: string): string {
  const root = findRepositoryRoot(dir);
  if (root === null) {
    throw new CliError(
      `${dir} is not inside a Git repository: run vidtk embed --write and check in the repository ` +
        'whose README shows the demo',
    );
  }
  return root;
}

/** Every path Git tracks under `root`, with `/` separators. */
export function trackedFiles(root: string): string[] {
  const result = git(root, ['ls-files', '-z']);
  if (result.status !== 0) {
    throw new CliError(`git ls-files failed in ${root}`);
  }
  return result.stdout.split('\0').filter((path) => path !== '');
}
