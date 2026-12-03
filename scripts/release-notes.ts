/**
 * Print one version's GitHub Release notes from CHANGELOG.md:
 * `node dist/scripts/release-notes.js 0.1.0`. Exits 1 if the changelog has no section
 * for that version, so a release never ships with empty notes.
 */

import { readFileSync } from 'node:fs';

/** Separate the trailing Common Doc comment from the version sections that precede it. */
export function splitChangelogFooter(changelog: string): { body: string; footer: string } {
  const footer = /\n(<!-- This document follows common-doc-guidelines\.md\.[^>]*-->)\s*$/.exec(
    changelog,
  );
  return footer === null
    ? { body: changelog, footer: '' }
    : { body: changelog.slice(0, footer.index), footer: footer[1]! };
}

/** The body under `## <version>` (with or without a leading `v` or a date), up to the next `## `. */
export function releaseNotes(changelog: string, version: string): string | undefined {
  const lines = splitChangelogFooter(changelog).body.split('\n');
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

/**
 * A version's section as a GitHub Release body: its introduction, then its sections under
 * "What's Changed" (`tbd guidelines release-notes-guidelines`).
 */
export function githubNotes(section: string): string {
  const lines = section.split('\n');
  const first = lines.findIndex((line) => line.startsWith('### '));
  if (first < 0) {
    return section;
  }
  const intro = lines.slice(0, first).join('\n').trim();
  const changes = lines.slice(first).join('\n').trim();
  return `${intro === '' ? '' : `${intro}\n\n`}## What's Changed\n\n${changes}`;
}

if (process.argv[1]?.endsWith('release-notes.js')) {
  const version = process.argv[2] ?? '';
  const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version.replace(/^v/, ''));
  if (notes === undefined) {
    process.stderr.write(`CHANGELOG.md has no notes for ${version}\n`);
    process.exitCode = 1;
  } else {
    process.stdout.write(`${githubNotes(notes)}\n`);
  }
}
