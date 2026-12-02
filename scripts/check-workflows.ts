/**
 * The workflow gate: `node dist/scripts/check-workflows.js [files...]`.
 *
 * It parses each workflow in .github/workflows and refuses, naming the file and line:
 *
 * - a workflow without top-level `permissions`, or with a write permission at workflow
 *   scope; a job-level write permission in a workflow that pull requests run; and
 *   `id-token: write` on a job with no protected `environment`;
 * - a runner job without a numeric `timeout-minutes` (a hang then fails in minutes, not
 *   GitHub's six hours), and a job that calls a reusable workflow, which this checker
 *   does not follow;
 * - a third-party action not pinned to a full commit SHA (a tag, even an exact one, can be
 *   moved to other code with no diff here); local actions (`./…`) are exempt;
 * - a checkout that keeps its credentials for later steps;
 * - any Actions cache: vidtk restores and saves none, so every workflow sets `cache-mode:
 *   none`, setup-node's automatic npm cache is off, setup-uv's cache is off, and
 *   `actions/cache` is not used;
 * - a concurrency group outside the workflow's own namespace (`ci-yml-…` for ci.yml), a
 *   validation workflow whose group is not keyed by pull-request number or run, and a
 *   non-validation workflow that cancels or replaces a pending run;
 * - the `pull_request_target` and `workflow_run` triggers, which run with the base
 *   repository's authority on input from elsewhere.
 *
 * It also requires CI to run every part of `npm run verify`, the handoff gate, and fails
 * when it finds no workflow or no job. `tbd guidelines ci-and-gates-rules` carries the
 * rules; tests/scripts.test.ts holds a workflow that breaks each one.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { isMap, isScalar, isSeq, LineCounter, parseDocument } from 'yaml';

const PINNED = /^[^@\s]+@[0-9a-f]{40}$/;
const FORBIDDEN_TRIGGERS = ['pull_request_target', 'workflow_run'];

function get(map: unknown, key: string): unknown {
  if (!isMap(map)) {
    return undefined;
  }
  return map.items.find((pair) => isScalar(pair.key) && pair.key.value === key)?.value;
}

function scalar(node: unknown): unknown {
  return isScalar(node) ? node.value : undefined;
}

/** The fixed concurrency namespace of a workflow file: `ci-yml` for `ci.yml`. */
export function namespace(file: string): string {
  return basename(file).replace(/\./g, '-');
}

/** The one group a validation workflow may use: per pull request, else per run. */
export function validationGroup(file: string): string {
  return (
    `${namespace(file)}-validation-` +
    "${{ github.event_name == 'pull_request' && format('pr-{0}', github.event.pull_request.number) || format('run-{0}', github.run_id) }}"
  );
}

const VALIDATION_CANCEL = "${{ github.event_name == 'pull_request' }}";

/** The events a workflow's `on` names, in its scalar, sequence, or mapping form. */
function triggers(on: unknown): string[] | undefined {
  if (isScalar(on)) {
    return [String(on.value)];
  }
  if (isSeq(on)) {
    return on.items.map((item) => String(scalar(item)));
  }
  if (isMap(on)) {
    return on.items.map((pair) => String(scalar(pair.key)));
  }
  return undefined;
}

/** Problems in one workflow's source, each naming the file and line. */
export function workflowProblems(source: string, file: string): string[] {
  const lines = new LineCounter();
  const doc = parseDocument(source, { lineCounter: lines, prettyErrors: false });
  if (doc.errors.length > 0) {
    return [`${file}: invalid YAML: ${doc.errors[0]!.message}`];
  }
  const at = (node: unknown): string => {
    const offset = (node as { range?: [number] } | undefined)?.range?.[0];
    return offset === undefined ? file : `${file}:${lines.linePos(offset).line}`;
  };
  const root = doc.contents;
  const problems: string[] = [];

  const events = triggers(get(root, 'on'));
  if (events === undefined) {
    problems.push(`${file}: no triggers (on)`);
  }
  for (const event of events ?? []) {
    if (FORBIDDEN_TRIGGERS.includes(event)) {
      problems.push(`${at(get(root, 'on'))}: the ${event} trigger is not allowed`);
    }
  }
  const validation = events?.includes('pull_request') ?? false;

  const permissions = get(root, 'permissions');
  if (permissions === undefined) {
    problems.push(`${file}: no top-level permissions`);
  } else if (isMap(permissions)) {
    for (const pair of permissions.items) {
      if (!['read', 'none'].includes(String(scalar(pair.value)))) {
        problems.push(
          `${at(pair.key)}: ${String(scalar(pair.key))}: ${String(scalar(pair.value))} at workflow scope; grant writes per job`,
        );
      }
    }
  } else if (scalar(permissions) !== 'read-all') {
    problems.push(`${at(permissions)}: permissions must be read-all or a mapping of reads`);
  }

  if (scalar(get(root, 'cache-mode')) !== 'none') {
    problems.push(`${file}: no top-level cache-mode: none (vidtk uses no Actions cache)`);
  }

  const concurrency = get(root, 'concurrency');
  const group = scalar(get(concurrency, 'group'));
  const cancel = scalar(get(concurrency, 'cancel-in-progress'));
  if (typeof group !== 'string') {
    problems.push(`${file}: no concurrency group`);
  } else if (validation) {
    if (group !== validationGroup(file)) {
      problems.push(
        `${at(concurrency)}: a validation workflow's concurrency group must be ${validationGroup(file)}`,
      );
    }
    if (cancel !== VALIDATION_CANCEL) {
      problems.push(
        `${at(concurrency)}: a validation workflow cancels exactly when the group does: cancel-in-progress: ${VALIDATION_CANCEL}`,
      );
    }
  } else {
    if (!group.startsWith(`${namespace(file)}-`) || group.includes('github.workflow')) {
      problems.push(
        `${at(concurrency)}: concurrency group ${group} is outside the namespace ${namespace(file)}-`,
      );
    }
    if (cancel !== false || scalar(get(concurrency, 'queue')) !== 'max') {
      problems.push(
        `${at(concurrency)}: a workflow that is not validation never cancels or replaces a run: cancel-in-progress: false and queue: max`,
      );
    }
  }

  const jobs = get(root, 'jobs');
  if (!isMap(jobs) || jobs.items.length === 0) {
    return [...problems, `${file}: no jobs`];
  }
  for (const pair of jobs.items) {
    const name = String(scalar(pair.key));
    const job = pair.value;
    if (get(job, 'uses') !== undefined) {
      problems.push(
        `${at(pair.key)}: job ${name} calls a reusable workflow, which this checker does not follow`,
      );
      continue;
    }
    const timeout = scalar(get(job, 'timeout-minutes'));
    if (typeof timeout !== 'number' || !Number.isInteger(timeout) || timeout <= 0) {
      problems.push(`${at(pair.key)}: job ${name} has no numeric timeout-minutes`);
    }
    const mode = get(job, 'cache-mode');
    if (mode !== undefined && scalar(mode) !== 'none') {
      problems.push(`${at(mode)}: job ${name} sets cache-mode: ${String(scalar(mode))}`);
    }
    const jobPermissions = get(job, 'permissions');
    if (jobPermissions !== undefined && !isMap(jobPermissions)) {
      problems.push(`${at(jobPermissions)}: job ${name}'s permissions must be a mapping`);
    }
    for (const grant of isMap(jobPermissions) ? jobPermissions.items : []) {
      const scope = String(scalar(grant.key));
      const level = String(scalar(grant.value));
      if (!['read', 'none', 'write'].includes(level)) {
        problems.push(
          `${at(grant.key)}: job ${name}: ${scope}: ${level} is not read, none, or write`,
        );
      } else if (level === 'write' && validation) {
        problems.push(
          `${at(grant.key)}: job ${name} grants ${scope}: write in a workflow pull requests run`,
        );
      } else if (
        scope === 'id-token' &&
        level === 'write' &&
        get(job, 'environment') === undefined
      ) {
        problems.push(
          `${at(grant.key)}: job ${name} grants id-token: write without a protected environment`,
        );
      }
    }
    const steps = get(job, 'steps');
    if (!isSeq(steps) || steps.items.length === 0) {
      problems.push(`${at(pair.key)}: job ${name} has no steps`);
      continue;
    }
    for (const step of steps.items) {
      problems.push(...stepProblems(step, at));
    }
  }
  return problems;
}

function stepProblems(step: unknown, at: (node: unknown) => string): string[] {
  const node = get(step, 'uses');
  if (!isScalar(node)) {
    return [];
  }
  const reference = String(node.value);
  if (reference.startsWith('./')) {
    return [];
  }
  const problems: string[] = [];
  if (!PINNED.test(reference)) {
    problems.push(`${at(node)}: ${reference} is not pinned to a full commit SHA`);
  }
  const action = reference.split('@')[0]!;
  const input = (key: string): unknown => scalar(get(get(step, 'with'), key));
  if (action === 'actions/checkout' && input('persist-credentials') !== false) {
    problems.push(`${at(node)}: checkout without persist-credentials: false`);
  }
  if (
    action === 'actions/setup-node' &&
    (input('package-manager-cache') !== false || input('cache') !== undefined)
  ) {
    problems.push(`${at(node)}: setup-node without package-manager-cache: false, or with cache`);
  }
  if (action === 'astral-sh/setup-uv' && input('enable-cache') !== false) {
    problems.push(`${at(node)}: setup-uv without enable-cache: false`);
  }
  if (action.startsWith('actions/cache')) {
    problems.push(`${at(node)}: ${action}: vidtk restores and saves no Actions cache`);
  }
  return problems;
}

/** Every `npm run <script>` a step of a workflow runs. */
export function scriptsRun(source: string): Set<string> {
  const found = new Set<string>();
  const doc = parseDocument(source);
  const jobs = get(doc.contents, 'jobs');
  for (const pair of isMap(jobs) ? jobs.items : []) {
    const steps = get(pair.value, 'steps');
    for (const step of isSeq(steps) ? steps.items : []) {
      const run = scalar(get(step, 'run'));
      for (const match of typeof run === 'string' ? run.matchAll(/\bnpm run ([\w:-]+)/g) : []) {
        found.add(match[1]!);
      }
    }
  }
  return found;
}

/** The parts of `verify` (`npm run a && npm run b …`) that no CI step runs. */
export function verifyProblems(verify: string | undefined, ciSource: string): string[] {
  const parts = [...(verify ?? '').matchAll(/\bnpm run ([\w:-]+)/g)].map((match) => match[1]!);
  if (parts.length === 0) {
    return ['package.json: the verify script runs no npm scripts'];
  }
  const run = scriptsRun(ciSource);
  return parts
    .filter((part) => !run.has(part))
    .map((part) => `ci.yml: no step runs npm run ${part}, a part of npm run verify`);
}

function main(args: string[]): number {
  const dir = '.github/workflows';
  const files =
    args.length > 0
      ? args
      : readdirSync(dir)
          .filter((name) => /\.ya?ml$/.test(name))
          .sort()
          .map((name) => join(dir, name));
  if (files.length === 0) {
    process.stderr.write(`check-workflows: no workflows in ${dir}\n`);
    return 1;
  }
  const problems = files.flatMap((file) => workflowProblems(readFileSync(file, 'utf8'), file));
  const ci = files.find((file) => basename(file) === 'ci.yml');
  if (ci === undefined) {
    problems.push(`check-workflows: no ci.yml among ${files.join(', ')}`);
  } else {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts?: Record<string, string>;
    };
    problems.push(...verifyProblems(pkg.scripts?.verify, readFileSync(ci, 'utf8')));
  }
  for (const problem of problems) {
    process.stderr.write(`${problem}\n`);
  }
  process.stdout.write(`${files.length} workflows, ${problems.length} problems\n`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-workflows.js')) {
  process.exitCode = main(process.argv.slice(2));
}
