/**
 * The advisory gate: `node dist/scripts/check-advisories.js`.
 *
 * It runs `npm audit --json` twice. Any moderate or worse advisory against what users
 * install (`--omit=dev`) fails, with no exceptions. Against the whole tree, an advisory
 * fails unless `acceptedAdvisories` in supply-chain-policy.json lists it with the bead
 * that tracks its fix and an expiry that has not passed. An accepted advisory that npm no
 * longer reports fails too, so the list cannot outlive its reason. Only the maintainer
 * approves an entry (SUPPLY-CHAIN-SECURITY.md).
 *
 * `--dev-report-only` prints the whole-tree problems without failing on them. It is a
 * tracked relaxation: ci.yml and package.json name the bead that removes it.
 *
 * Exits 0 when nothing fails, 1 on a failing advisory or entry, and 2 when npm audit
 * gives no report to read.
 */

import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

/** An advisory the policy accepts until `expires` (YYYY-MM-DD, the last day it holds). */
export interface Accepted {
  id: string;
  package: string;
  bead: string;
  expires: string;
  reason: string;
}

/** One advisory npm audit reports against one package. */
export interface Advisory {
  id: string;
  package: string;
  severity: string;
  title: string;
}

const GATED = ['moderate', 'high', 'critical'];

/** The moderate-or-worse advisories in an `npm audit --json` report, sorted and unique. */
export function advisories(report: unknown): Advisory[] {
  const vulnerabilities = (report as { vulnerabilities?: unknown } | null)?.vulnerabilities;
  if (typeof vulnerabilities !== 'object' || vulnerabilities === null) {
    throw new Error('npm audit printed no vulnerabilities object');
  }
  const found = new Map<string, Advisory>();
  for (const entry of Object.values(vulnerabilities as Record<string, { via?: unknown[] }>)) {
    for (const via of entry.via ?? []) {
      if (typeof via !== 'object' || via === null) {
        continue; // a package name: the advisory itself is listed under that package
      }
      const { url, name, severity, title } = via as Record<string, unknown>;
      const id = typeof url === 'string' ? url.slice(url.lastIndexOf('/') + 1) : '';
      if (id === '' || typeof name !== 'string' || typeof severity !== 'string') {
        throw new Error(`npm audit reported an advisory without a URL, package, or severity`);
      }
      if (GATED.includes(severity)) {
        found.set(`${id} ${name}`, { id, package: name, severity, title: String(title) });
      }
    }
  }
  return [...found.values()].sort(
    (a, b) => a.id.localeCompare(b.id) || a.package.localeCompare(b.package),
  );
}

/** Why the reports fail the gate; empty when they pass. `today` is YYYY-MM-DD. */
export function advisoryProblems(
  production: Advisory[],
  all: Advisory[],
  accepted: Accepted[],
  today: string,
): string[] {
  const problems = production.map(
    (a) => `${a.id} (${a.severity}, ${a.package}) is in what users install: ${a.title}`,
  );
  const listed = (a: Advisory): Accepted | undefined =>
    accepted.find((entry) => entry.id === a.id && entry.package === a.package);
  for (const a of all) {
    const entry = listed(a);
    if (entry === undefined) {
      problems.push(`${a.id} (${a.severity}, ${a.package}) is not accepted: ${a.title}`);
    } else if (entry.expires < today) {
      problems.push(`${a.id} (${a.package}) was accepted until ${entry.expires} (${entry.bead})`);
    }
  }
  for (const entry of accepted) {
    if (!/^vt-\w+$/.test(entry.bead) || !/^\d{4}-\d{2}-\d{2}$/.test(entry.expires)) {
      problems.push(
        `${entry.id} (${entry.package}): an entry needs a bead and a YYYY-MM-DD expiry`,
      );
    }
    if (!all.some((a) => a.id === entry.id && a.package === entry.package)) {
      problems.push(`${entry.id} (${entry.package}) is accepted but no longer reported; remove it`);
    }
  }
  return problems;
}

function audit(args: string[]): Advisory[] {
  const result = spawnSync('npm', ['audit', '--json', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (result.error !== undefined) {
    throw new Error(`npm audit did not run: ${result.error.message}`, { cause: result.error });
  }
  let report: unknown;
  try {
    report = JSON.parse(result.stdout);
  } catch (error) {
    throw new Error(`npm audit printed no JSON (exit ${result.status}): ${result.stderr.trim()}`, {
      cause: error,
    });
  }
  return advisories(report);
}

function main(args: string[]): number {
  const devReportOnly = args.includes('--dev-report-only');
  const policy = JSON.parse(readFileSync('supply-chain-policy.json', 'utf8')) as {
    acceptedAdvisories?: Accepted[];
  };
  const accepted = policy.acceptedAdvisories ?? [];
  const production = audit(['--omit=dev']);
  const all = audit([]);
  const today = new Date().toISOString().slice(0, 10);
  const gated = advisoryProblems(
    production,
    devReportOnly ? [] : all,
    devReportOnly ? [] : accepted,
    today,
  );
  const reported = devReportOnly ? advisoryProblems([], all, accepted, today) : [];
  for (const problem of gated) {
    process.stderr.write(`${problem}\n`);
  }
  for (const problem of reported) {
    process.stderr.write(`report only: ${problem}\n`);
  }
  const problems = gated;
  process.stdout.write(
    `${production.length} advisories in what users install, ${all.length} in all, ` +
      `${accepted.length} accepted, ${problems.length} problems\n`,
  );
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-advisories.js')) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    process.stderr.write(
      `check-advisories: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 2;
  }
}
