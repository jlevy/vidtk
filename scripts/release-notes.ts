/**
 * Print one version's section of CHANGELOG.md, for its GitHub Release:
 * `node dist/scripts/release-notes.js 0.1.0`. Exits 1 if the changelog has no section
 * for that version, so a release never ships with empty notes.
 */

import { readFileSync } from 'node:fs';

/** The body under `## <version>` (with or without a leading `v` or a date), up to the next `## `. */
export function releaseNotes(changelog: string, version: string): string | undefined {
  const lines = changelog.split('\n');
  const heading = new RegExp(`^## \\[?v?${version.replace(/\./g, '\\.')}\\]?(\\s|$)`);
  const start = lines.findIndex((line) => heading.test(line));
  if (start < 0) {
    return undefined;
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => line.startsWith('## '));
  const body = (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  return body === '' ? undefined : body;
}

if (process.argv[1]?.endsWith('release-notes.js')) {
  const version = process.argv[2] ?? '';
  const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version.replace(/^v/, ''));
  if (notes === undefined) {
    process.stderr.write(`CHANGELOG.md has no notes for ${version}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`${notes}\n`);
  }
}
