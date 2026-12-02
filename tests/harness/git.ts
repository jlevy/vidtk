/**
 * Git for tests, run as `src/publish/git.ts` runs it: without the GIT_* variables a hook
 * or a parent repository exported, so a test's repository is its own even when the
 * tests run from a Git hook. A fixed identity and no signing keep commits independent of
 * the machine's Git config. `tests/fixtures/publish/git` does the same for the golden
 * sessions.
 */

import { execFileSync } from 'node:child_process';
import { gitEnvironment } from '../../src/core/tools.js';

const CONFIG = ['-c', 'user.name=vidtk', '-c', 'user.email=vidtk@example.com'];

/** Run `git -C <dir> <args>` and return what it printed. */
export function git(dir: string, ...args: string[]): string {
  return execFileSync('git', [...CONFIG, '-c', 'commit.gpgsign=false', '-C', dir, ...args], {
    encoding: 'utf8',
    env: gitEnvironment(),
  });
}

/** Make `dir` a new, empty repository. */
export function gitInit(dir: string): void {
  git(dir, 'init', '-q');
}
