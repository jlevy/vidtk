/**
 * Changelog fragments: `node dist/scripts/changelog.js check` and
 * `node dist/scripts/changelog.js assemble <version>`.
 *
 * Each user-visible change adds one file, `changelog.d/<slug>.<type>.md`, holding its
 * bullets, so open pull requests never edit the same lines of CHANGELOG.md. Release
 * preparation assembles them into the version's section under the headings of
 * `tbd guidelines release-notes-guidelines`, in its order, and deletes them.
 * `check` (in `npm run ci:quality`) refuses a fragment with an unknown type or a body that
 * is not bullets, and a version section with an unknown or misordered heading.
 */

import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../src/core/fsutil.js';
import { fail } from './lib/process.js';
import { splitChangelogFooter } from './release-notes.js';

/** Fragment types and the section each fills, in the order sections appear. */
export const SECTIONS: Record<string, string> = {
  feature: 'Features',
  fix: 'Fixes',
  content: 'Guidelines and content',
  refactor: 'Refactoring',
  docs: 'Documentation',
};

export interface Fragment {
  name: string;
  type: string;
  body: string;
}

/** Why a fragment is malformed; empty when it is well formed. */
export function fragmentProblems(fragment: Fragment): string[] {
  const problems: string[] = [];
  if (!/^[a-z0-9][a-z0-9-]*\.[a-z]+\.md$/.test(fragment.name)) {
    problems.push(`${fragment.name}: name it <slug>.<type>.md`);
  }
  if (!(fragment.type in SECTIONS)) {
    problems.push(`${fragment.name}: the type is one of ${Object.keys(SECTIONS).join(', ')}`);
  }
  const lines = fragment.body.trim().split('\n');
  if (lines[0]?.startsWith('- ') !== true || lines.some((line) => !/^(- | {2}\S)/.test(line))) {
    problems.push(`${fragment.name}: the body is bullets ("- "), continued by two-space indents`);
  }
  return problems;
}

/** Why a changelog's version sections are malformed. */
export function changelogProblems(changelog: string): string[] {
  const problems: string[] = [];
  const order = Object.values(SECTIONS);
  let last = -1;
  let version = '';
  for (const line of changelog.split('\n')) {
    if (line.startsWith('## ')) {
      version = line.slice(3);
      last = -1;
    } else if (line.startsWith('### ')) {
      const index = order.indexOf(line.slice(4));
      if (index < 0) {
        problems.push(`CHANGELOG.md ${version}: unknown section "${line.slice(4)}"`);
      } else if (index <= last) {
        problems.push(`CHANGELOG.md ${version}: "${line.slice(4)}" is out of order`);
      }
      last = Math.max(last, index);
    }
  }
  return problems;
}

/** The changelog with the fragments' bullets in `version`'s section, which it makes if absent. */
export function assemble(changelog: string, fragments: Fragment[], version: string): string {
  const { body, footer } = splitChangelogFooter(changelog);
  const lines = body.trimEnd().split('\n');
  let start = lines.findIndex((line) => line === `## ${version}`);
  if (start < 0) {
    const first = lines.findIndex((line) => line.startsWith('## '));
    start = first < 0 ? lines.length : first;
    lines.splice(start, 0, `## ${version}`, '');
  }
  for (const [type, title] of Object.entries(SECTIONS)) {
    const bullets = fragments
      .filter((fragment) => fragment.type === type)
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((fragment) => fragment.body.trim().split('\n'));
    if (bullets.length === 0) {
      continue;
    }
    const end = lines.findIndex((line, i) => i > start && line.startsWith('## '));
    const sectionEnd = end < 0 ? lines.length : end;
    const heading = lines.findIndex(
      (line, i) => i > start && i < sectionEnd && line === `### ${title}`,
    );
    if (heading >= 0) {
      const next = lines.findIndex(
        (line, i) => i > heading && (line.startsWith('### ') || line.startsWith('## ')),
      );
      let at = next < 0 ? lines.length : next;
      while (at > heading + 1 && lines[at - 1] === '') {
        at--;
      }
      lines.splice(at, 0, ...bullets);
    } else {
      const later = Object.values(SECTIONS).slice(Object.values(SECTIONS).indexOf(title) + 1);
      const before = lines.findIndex(
        (line, i) =>
          i > start && i < sectionEnd && later.includes(line.slice(4)) && line.startsWith('### '),
      );
      const at = before < 0 ? sectionEnd : before;
      const block = [`### ${title}`, '', ...bullets, ''];
      if (lines[at - 1] !== '') {
        block.unshift('');
      }
      lines.splice(at, 0, ...block);
    }
  }
  const assembled = lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd();
  return footer === '' ? `${assembled}\n` : `${assembled}\n\n${footer}\n`;
}

/** The fragments in `dir`, every Markdown file but its README. */
export function readFragments(dir: string): Fragment[] {
  return readdirSync(dir)
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort()
    .map((name) => ({
      name,
      type: name.split('.').at(-2) ?? '',
      body: splitChangelogFooter(readFileSync(join(dir, name), 'utf8')).body,
    }));
}

function main(args: string[]): void {
  const dir = 'changelog.d';
  const fragments = readFragments(dir);
  const changelog = readFileSync('CHANGELOG.md', 'utf8');
  const problems = [...fragments.flatMap(fragmentProblems), ...changelogProblems(changelog)];
  if (problems.length > 0) {
    throw new Error(problems.join('\n'));
  }
  const [command, version] = args;
  if (command === 'check') {
    process.stdout.write(`changelog: ${fragments.length} fragments, 0 problems\n`);
  } else if (command === 'assemble' && version !== undefined && /^\d+\.\d+\.\d+/.test(version)) {
    writeFileAtomic('CHANGELOG.md', assemble(changelog, fragments, version));
    for (const fragment of fragments) {
      rmSync(join(dir, fragment.name));
    }
    process.stdout.write(`changelog: assembled ${fragments.length} fragments into ${version}\n`);
  } else {
    throw new Error('usage: changelog check | changelog assemble <version>');
  }
}

if (process.argv[1]?.endsWith('changelog.js')) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    fail('changelog', error);
  }
}
