/** The repository a demo is published from: its root, and the files Git tracks in it. */

import { spawnSync } from 'node:child_process';
import { CliError } from '../core/errors.js';

/** Git, without variables a hook or a parent repository exported (GIT_DIR and its kin). */
function git(dir: string, args: string[]): { status: number | null; stdout: string } {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const result = spawnSync('git', ['-C', dir, ...args], {
    encoding: 'utf8',
    env,
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: result.status, stdout: result.stdout };
}

/** The root of the Git repository holding `dir`; declarations and READMEs are relative to it. */
export function repositoryRoot(dir: string): string {
  const result = git(dir, ['rev-parse', '--show-toplevel']);
  if (result.status !== 0) {
    throw new CliError(
      `${dir} is not inside a Git repository: run vidtk embed --write and check in the repository ` +
        'whose README shows the demo',
    );
  }
  return result.stdout.trim();
}

/** Every path Git tracks under `root`, with `/` separators. */
export function trackedFiles(root: string): string[] {
  const result = git(root, ['ls-files', '-z']);
  if (result.status !== 0) {
    throw new CliError(`git ls-files failed in ${root}`);
  }
  return result.stdout.split('\0').filter((path) => path !== '');
}
