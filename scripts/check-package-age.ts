/**
 * The cool-off gate: `node dist/scripts/check-package-age.js`.
 *
 * Every package in package-lock.json must have been published at least
 * `minimumReleaseAgeDays` (supply-chain-policy.json) before now, so a compromised release
 * is likely to be noticed by someone else before vidtk takes it. Packages listed in
 * `firstParty` (published by this project's own author) are exempt by name; their
 * integrity is still checked by `npm ci` and `npm audit signatures`.
 * SUPPLY-CHAIN-SECURITY.md has the policy.
 */

import { readFileSync } from 'node:fs';

interface Policy {
  minimumReleaseAgeDays: number;
  firstParty: string[];
}

interface Locked {
  name: string;
  version: string;
}

const DAY_MS = 86_400_000;
const CONCURRENCY = 8;

/** Every package the lockfile installs, by name and version. */
export function lockedPackages(lock: {
  packages?: Record<string, { version?: string; link?: boolean }>;
}): Locked[] {
  const found = new Map<string, Locked>();
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    if (path === '' || entry.link === true || entry.version === undefined) {
      continue;
    }
    const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length);
    found.set(`${name}@${entry.version}`, { name, version: entry.version });
  }
  return [...found.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

/** Packages published less than `days` before `now`, given each one's publication time. */
export function tooNew(
  published: { pkg: Locked; time: string }[],
  days: number,
  now: number,
  firstParty: string[],
): string[] {
  return published
    .filter(
      ({ pkg, time }) => !firstParty.includes(pkg.name) && now - Date.parse(time) < days * DAY_MS,
    )
    .map(({ pkg, time }) => `${pkg.name}@${pkg.version} was published ${time}`);
}

async function publishedAt(pkg: Locked): Promise<string> {
  const url = `https://registry.npmjs.org/${pkg.name.replace('/', '%2F')}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const time = ((await response.json()) as { time?: Record<string, string> }).time?.[pkg.version];
  if (time === undefined) {
    throw new Error(`${pkg.name}@${pkg.version}: the registry lists no publication time`);
  }
  return time;
}

/** Exemptions that name no locked package: an exemption outlives its reason otherwise. */
export function staleExemptions(packages: Locked[], firstParty: string[]): string[] {
  return firstParty.filter((name) => !packages.some((pkg) => pkg.name === name));
}

async function main(): Promise<number> {
  const policy = JSON.parse(readFileSync('supply-chain-policy.json', 'utf8')) as Policy;
  const packages = lockedPackages(JSON.parse(readFileSync('package-lock.json', 'utf8')) as object);
  // A lockfile always installs something; an empty list means it was not read.
  if (packages.length === 0) {
    throw new Error('package-lock.json lists no packages');
  }
  const stale = staleExemptions(packages, policy.firstParty);
  if (stale.length > 0) {
    throw new Error(`supply-chain-policy.json exempts ${stale.join(', ')}, which nothing installs`);
  }
  const published: { pkg: Locked; time: string }[] = [];
  for (let i = 0; i < packages.length; i += CONCURRENCY) {
    const batch = packages.slice(i, i + CONCURRENCY);
    const times = await Promise.all(batch.map(publishedAt));
    batch.forEach((pkg, j) => published.push({ pkg, time: times[j]! }));
  }
  const problems = tooNew(published, policy.minimumReleaseAgeDays, Date.now(), policy.firstParty);
  for (const problem of problems) {
    process.stderr.write(`${problem}, inside the ${policy.minimumReleaseAgeDays}-day cool-off\n`);
  }
  process.stdout.write(
    `${packages.length} locked packages, ${problems.length} inside the cool-off\n`,
  );
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-package-age.js')) {
  main().then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      process.stderr.write(
        `check-package-age: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      process.exitCode = 2;
    },
  );
}
