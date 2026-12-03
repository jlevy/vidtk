/**
 * The documentation check: `node dist/scripts/check-docs.js`.
 *
 * - Every tracked Markdown document ends with the common-doc footer
 *   (`tbd guidelines common-doc-guidelines`), except files tbd installs, goldens,
 *   fixtures, changelog fragments, the changelog, and CLAUDE.md (one include line).
 * - Every relative link in a document's prose resolves to a tracked file or directory.
 *   Code is not prose, and dated records under docs/project/ link to what existed then.
 * - No golden session holds a path from the machine that recorded it.
 */

import { readFileSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { gitEnvironment } from '../src/core/tools.js';
import { fail, output } from './lib/process.js';

export const FOOTER = 'This document follows common-doc-guidelines.md.';

const NO_FOOTER = [
  /^\.(agents|claude|codex|tbd)\//,
  /^tests\/(golden|fixtures)\//,
  /^changelog\.d\/(?!README\.md$)/,
  /^CHANGELOG\.md$/,
  /^CLAUDE\.md$/,
];

/** Paths that name the recording machine: a home directory or a macOS temporary root. */
const MACHINE = /(\/Users\/[^/\s]+|\/home\/[^/\s]+|\/private\/var\/folders)\//;

/** Why one document fails the check, given every tracked path. */
export function docProblems(path: string, text: string, tracked: Set<string>): string[] {
  const problems: string[] = [];
  if (!NO_FOOTER.some((pattern) => pattern.test(path)) && !text.includes(FOOTER)) {
    problems.push(`${path}: no common-doc footer`);
  }
  if (path.startsWith('tests/golden/') || path.startsWith('docs/project/')) {
    const machine = path.startsWith('tests/golden/') ? MACHINE.exec(text) : null;
    if (machine !== null) {
      problems.push(`${path}: holds the machine-specific path ${machine[1]!}`);
    }
    return problems;
  }
  const prose = text.replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
  for (const match of prose.matchAll(/\]\(([^)\s]+)\)/g)) {
    const target = match[1]!.split('#')[0]!;
    if (target === '' || /^[a-z]+:/i.test(target)) {
      continue;
    }
    const resolved = normalize(join(dirname(path), target)).replace(/\/$/, '');
    const isTracked =
      tracked.has(resolved) || [...tracked].some((file) => file.startsWith(`${resolved}/`));
    if (!isTracked) {
      problems.push(`${path}: the link ${match[1]!} names no tracked file`);
    }
  }
  return problems;
}

function main(): number {
  const tracked = new Set(
    output('git', ['-C', PACKAGE_ROOT, 'ls-files'], { env: gitEnvironment() })
      .split('\n')
      .filter((line) => line !== ''),
  );
  const docs = [...tracked].filter((path) => path.endsWith('.md')).sort();
  if (docs.length === 0) {
    throw new Error('git ls-files lists no Markdown');
  }
  const problems = docs.flatMap((path) =>
    docProblems(path, readFileSync(join(PACKAGE_ROOT, path), 'utf8'), tracked),
  );
  for (const problem of problems) {
    process.stderr.write(`${problem}\n`);
  }
  process.stdout.write(`${docs.length} documents, ${problems.length} problems\n`);
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-docs.js')) {
  try {
    process.exitCode = main();
  } catch (error) {
    fail('check-docs', error);
  }
}
