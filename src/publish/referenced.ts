/**
 * `vidtk referenced`: which delivery sets a file names, and which known sets it does not,
 * so a caller can prune them from a host. A set is known from a directory of manifests
 * (`<out>/sets`, where `prepare` writes them) or from a host's listing of file names or
 * URLs, one per line, such as `gh release view --json assets` prints.
 *
 * Only what a reader sees counts: a name inside an HTML comment or a fenced code block
 * does not keep its set. Each file is read on its own, as a reader reads it, so an
 * unclosed fence in one hides nothing in the next. A member served from its own URL
 * (`manifest.ts`) need not have its name in that URL, so the committed declarations' URLs
 * count as their members' names.
 *
 * A set id of any length a manifest allows is found, whatever `publish.set_id_length` is:
 * a set prepared at another length is still a set, and pruning must never take one a
 * file names because the command ran without the settings it was prepared with.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CliError, EXIT_USAGE } from '../core/errors.js';
import { isNotFound } from '../core/fsutil.js';
import { findDeclarations } from './check.js';
import {
  demoName,
  EXTENSIONS,
  manifestName,
  parseSetFile,
  type Role,
  setMembers,
} from './manifest.js';
import { containsUrl, visibleText } from './readme.js';

export interface SetRef {
  /** `<demo>-<set id>`. */
  key: string;
  demo: string;
  set: string;
  /** The set's file names that the source names, sorted. */
  files: string[];
}

const EXTENSION_GROUP = [...Object.values(EXTENSIONS), '.json'].map((e) => e.slice(1)).join('|');

/**
 * Set file names anywhere in a text: `<demo>-<set id>.<ext>`, the set id being the 8 to 64
 * hex digits a manifest allows, after the name's last `-`.
 */
const SET_NAMES = new RegExp(
  `(?<![A-Za-z0-9._-])([A-Za-z0-9][A-Za-z0-9._-]*?)-([0-9a-f]{8,64})\\.(${EXTENSION_GROUP})(?![A-Za-z0-9._-])`,
  'g',
);

function collect(names: Iterable<[string, string, string]>): SetRef[] {
  const sets = new Map<string, SetRef>();
  for (const [file, demo, set] of names) {
    const key = `${demo}-${set}`;
    const ref = sets.get(key) ?? { key, demo, set, files: [] };
    if (!ref.files.includes(file)) {
      ref.files.push(file);
    }
    sets.set(key, ref);
  }
  return [...sets.values()]
    .map((ref) => ({ ...ref, files: ref.files.sort() }))
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

/** A member served from its own URL, as a committed declaration names it. */
export interface DeclaredUrl {
  url: string;
  /** The member's file name. */
  name: string;
  demo: string;
  set: string;
}

/**
 * The sets whose file names a reader sees in any of `texts`, or whose members' declared
 * URLs the reader sees. Each text is one file, read on its own.
 */
export function referencedSets(
  texts: readonly string[],
  declared: readonly DeclaredUrl[] = [],
): SetRef[] {
  const visible = texts.map(visibleText);
  return collect([
    ...visible.flatMap((text) =>
      [...text.matchAll(SET_NAMES)].map(
        (m) => [`${m[1]!}-${m[2]!}.${m[3]!}`, m[1]!, m[2]!] as [string, string, string],
      ),
    ),
    ...declared
      .filter((member) => visible.some((text) => containsUrl(text, member.url)))
      .map((member) => [member.name, member.demo, member.set] as [string, string, string]),
  ]);
}

/**
 * The members' own URLs the committed declarations under `root` give
 * (`publish.declaration`), and a warning for each declaration that cannot be read.
 */
export function declaredUrls(
  root: string,
  template: string,
): { urls: DeclaredUrl[]; warnings: string[] } {
  const urls: DeclaredUrl[] = [];
  const warnings: string[] = [];
  for (const path of findDeclarations(root, template)) {
    let parsed;
    try {
      parsed = parseSetFile(readFileSync(join(root, path), 'utf8'), path);
    } catch (error) {
      if (!(error instanceof CliError)) {
        throw error;
      }
      warnings.push(
        `${path} is not a declaration vidtk can read, so its URLs keep no set: run vidtk check`,
      );
      continue;
    }
    const demo = demoName(parsed.manifest)!;
    for (const [role, asset] of setMembers(parsed.manifest.assets)) {
      const url = parsed.urls[role];
      if (url !== undefined) {
        urls.push({ url, name: asset.name, demo, set: parsed.manifest.set });
      }
    }
  }
  return { urls, warnings };
}

/** The sets in a directory of manifests: every member, and the manifest itself. */
export function setsInDirectory(dir: string): SetRef[] {
  let entries: string[];
  try {
    entries = readdirSync(dir).filter((name) => name.endsWith('.json'));
  } catch (error) {
    if (!isNotFound(error)) {
      throw error;
    }
    throw new CliError(
      `${dir} does not exist: name the directory prepare wrote sets to`,
      EXIT_USAGE,
      {
        cause: error,
      },
    );
  }
  const names: [string, string, string][] = [];
  for (const entry of entries.sort()) {
    let parsed;
    try {
      parsed = parseSetFile(readFileSync(join(dir, entry), 'utf8'), entry);
    } catch (error) {
      if (!(error instanceof CliError)) {
        throw error;
      }
      continue; // a receipt or another JSON file, not a set
    }
    const demo = demoName(parsed.manifest);
    if (demo === null || entry !== manifestName(demo, parsed.manifest.set)) {
      continue;
    }
    for (const [, asset] of setMembers(parsed.manifest.assets)) {
      names.push([asset.name, demo, parsed.manifest.set]);
    }
    names.push([entry, demo, parsed.manifest.set]);
  }
  return collect(names);
}

/** The members every set has; a set may also have a GIF. */
const REQUIRED: readonly Role[] = ['webp', 'still', 'video'];

/** The files of a set that a listing lacks: its manifest, or a member every set has. */
export function missingFrom(ref: SetRef): string[] {
  return [
    manifestName(ref.demo, ref.set),
    ...REQUIRED.map((role) => `${ref.key}${EXTENSIONS[role]}`),
  ].filter((name) => !ref.files.includes(name));
}

/**
 * The sets a host's listing names: one file name or URL per line. A set counts only when
 * the listing holds it whole under one name, its manifest and each member every set has
 * (the WebP, the still, and the MP4), since `prepare` makes them all and the upload step
 * sends them together. Names that only look like a set, such as another project's files
 * or a set whose upload stopped partway, are never offered for pruning; they come back as
 * `unconfirmed`.
 */
export function setsInListing(listing: string): { sets: SetRef[]; unconfirmed: SetRef[] } {
  const pattern = new RegExp(`^${SET_NAMES.source}$`);
  const all = collect(
    listing
      .split(/\r?\n/)
      .map((line) => line.trim().split(/[/?#]/).filter(Boolean).at(-1) ?? '')
      .flatMap((name) => {
        const m = pattern.exec(name);
        return m === null ? [] : [[name, m[1]!, m[2]!] as [string, string, string]];
      }),
  );
  const listed = (ref: SetRef): boolean => missingFrom(ref).length === 0;
  return { sets: all.filter(listed), unconfirmed: all.filter((ref) => !listed(ref)) };
}

/** The known sets the file does not reference, which a caller may prune. */
export function unreferencedSets(referenced: SetRef[], known: SetRef[]): SetRef[] {
  const kept = new Set(referenced.map((ref) => ref.key));
  return known.filter((ref) => !kept.has(ref.key));
}
