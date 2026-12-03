/**
 * Runs before every test file (vitest.config.ts, setupFiles). A test's subprocesses
 * inherit this environment, so the GIT_* variables a hook or a parent repository exported
 * are dropped here, before any test spawns Git or the CLI: a fixture repository is then
 * its own, even when the tests run from a pre-push hook in a linked worktree.
 * scripts/scrub-git-env.mjs does the same for the hook's own commands.
 */

import { gitEnvironment } from '../src/core/tools.js';

const kept = gitEnvironment();
for (const name of Object.keys(process.env)) {
  if (!(name in kept)) {
    Reflect.deleteProperty(process.env, name);
  }
}
