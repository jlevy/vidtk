/**
 * Conventional Commit subjects (`tbd guidelines commit-conventions`):
 * `node scripts/check-commits.mjs <range>` checks the subject of every non-merge commit in
 * a Git range (CI passes a pull request's own commits), and
 * `node scripts/check-commits.mjs --message-file <path>` checks one message (lefthook's
 * commit-msg hook). Plain JavaScript, so the hook runs it unbuilt. Commits made before
 * the convention are not rewritten; the check only sees new ranges.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** The types: classic ones, then the agentic extensions. */
export const TYPES = [
  'feat',
  'fix',
  'style',
  'refactor',
  'test',
  'chore',
  'docs',
  'plan',
  'research',
  'ops',
  'process',
];

const SUBJECT = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S`);
const MAX = 72;

/** Why a subject breaks the convention, or undefined when it keeps it. */
export function subjectProblem(subject) {
  if (/^(Revert|fixup!|squash!) /.test(subject)) {
    return undefined;
  }
  if (!SUBJECT.test(subject)) {
    return `"${subject}" is not <type>[(scope)][!]: <description>, with a type of ${TYPES.join(', ')}`;
  }
  if (subject.length > MAX) {
    return `"${subject}" is ${subject.length} characters; keep a subject to ${MAX}`;
  }
  return undefined;
}

function subjects(args) {
  if (args[0] === '--message-file' && args[1] !== undefined) {
    return [readFileSync(args[1], 'utf8').split('\n')[0] ?? ''];
  }
  if (args.length === 1) {
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
    );
    const log = spawnSync('git', ['log', '--no-merges', '--format=%s', args[0]], {
      encoding: 'utf8',
      env,
    });
    if (log.status !== 0) {
      throw new Error(`git log ${args[0]} failed: ${log.stderr.trim()}`);
    }
    const found = log.stdout.split('\n').filter((line) => line !== '');
    if (found.length === 0) {
      throw new Error(`${args[0]} holds no commits to check`);
    }
    return found;
  }
  throw new Error('usage: check-commits <range> | check-commits --message-file <path>');
}

if (process.argv[1]?.endsWith('check-commits.mjs')) {
  try {
    const checked = subjects(process.argv.slice(2));
    const problems = checked.map(subjectProblem).filter((problem) => problem !== undefined);
    for (const problem of problems) {
      process.stderr.write(`${problem}\n`);
    }
    process.stdout.write(`${checked.length} commit subjects, ${problems.length} problems\n`);
    process.exitCode = problems.length === 0 ? 0 : 1;
  } catch (error) {
    process.stderr.write(
      `check-commits: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}
