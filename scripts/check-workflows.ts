/**
 * The workflow gate: `node dist/scripts/check-workflows.js [files...]`.
 *
 * Every workflow in .github/workflows must declare top-level `permissions`, every job
 * must set `timeout-minutes` (a hang then fails in minutes, not GitHub's six hours), and
 * every third-party action must be pinned to a full commit SHA: a tag, even an exact one,
 * can be moved to other code with no diff here. Local actions (`./…`) are exempt, since
 * their code is in the diff. `tbd guidelines ci-and-gates-rules` carries the rules.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml';

const PINNED = /^[^@\s]+@[0-9a-f]{40}$/;

function get(map: unknown, key: string): unknown {
  if (!isMap(map)) {
    return undefined;
  }
  return map.items.find((pair) => isScalar(pair.key) && pair.key.value === key)?.value;
}

/** Problems in one workflow's source, each naming the file and line. */
export function workflowProblems(source: string, file: string): string[] {
  const lines = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lines, prettyErrors: false });
  if (doc.errors.length > 0) {
    return [`${file}: invalid YAML: ${doc.errors[0]!.message}`];
  }
  const at = (node: unknown): number =>
    lines.linePos((node as { range?: [number] } | undefined)?.range?.[0] ?? 0).line;
  const problems: string[] = [];
  if (get(doc.contents, 'permissions') === undefined) {
    problems.push(`${file}: no top-level permissions`);
  }
  const jobs = get(doc.contents, 'jobs');
  if (!isMap(jobs)) {
    return [...problems, `${file}: no jobs`];
  }
  for (const pair of jobs.items) {
    const name = isScalar(pair.key) ? String(pair.key.value) : '?';
    const job = pair.value;
    if (get(job, 'uses') === undefined && get(job, 'timeout-minutes') === undefined) {
      problems.push(`${file}:${at(pair.key)}: job ${name} has no timeout-minutes`);
    }
    const steps = get(job, 'steps');
    const uses = [
      get(job, 'uses'),
      ...(isSeq(steps) ? steps.items.map((step) => get(step, 'uses')) : []),
    ];
    for (const node of uses) {
      if (!isScalar(node)) {
        continue;
      }
      const reference = String(node.value);
      if (!reference.startsWith('./') && !PINNED.test(reference)) {
        problems.push(`${file}:${at(node)}: ${reference} is not pinned to a full commit SHA`);
      }
    }
  }
  return problems;
}

function main(args: string[]): number {
  const dir = '.github/workflows';
  const files =
    args.length > 0
      ? args
      : readdirSync(dir)
          .filter((name) => /\.ya?ml$/.test(name))
          .map((name) => join(dir, name));
  const problems = files.flatMap((file) => workflowProblems(readFileSync(file, 'utf8'), file));
  for (const problem of problems) {
    process.stderr.write(`${problem}\n`);
  }
  process.stdout.write(`${files.length} workflows, ${problems.length} problems\n`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-workflows.js')) {
  process.exitCode = main(process.argv.slice(2));
}
