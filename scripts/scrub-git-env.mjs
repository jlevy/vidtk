/**
 * Run a command without the GIT_* variables a hook exports:
 * `node scripts/scrub-git-env.mjs <command> [args...]`.
 *
 * Git exports GIT_DIR, GIT_INDEX_FILE, and their kin into hooks (always when pushing from
 * a linked worktree), and they would point every Git the gate runs, test fixtures
 * included, at this repository. lefthook.yml runs every hook command through this
 * wrapper; tests/setup.ts scrubs the same variables for runs outside hooks. It is plain
 * JavaScript so a hook can run it before anything is built, and tests/scripts.test.ts
 * holds it to the same result as src/core/tools.ts's gitEnvironment().
 */

import { spawnSync } from 'node:child_process';

/** `env` without the variables that point Git at another repository. */
export function scrubbed(env) {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_')));
}

if (process.argv[1]?.endsWith('scrub-git-env.mjs')) {
  const [command, ...args] = process.argv.slice(2);
  if (command === undefined) {
    process.stderr.write('usage: scrub-git-env <command> [args...]\n');
    process.exitCode = 2;
  } else {
    const result = spawnSync(command, args, { stdio: 'inherit', env: scrubbed(process.env) });
    if (result.error !== undefined) {
      process.stderr.write(`scrub-git-env: ${command} did not start: ${result.error.message}\n`);
    }
    process.exitCode = result.status ?? 1;
  }
}
