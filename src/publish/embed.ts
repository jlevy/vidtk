/**
 * `vidtk embed`: the `<picture>` embed of a prepared set served from a base URL, its
 * members' own URLs, or both, and, with `write`, the README's demo block replaced by it
 * and the declaration written. It reads no host: run `vidtk check` with the same base URL
 * and `--url` values first, and chain the two with `&&` so the README changes only once
 * the host holds the whole set.
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CliError, EXIT_USAGE } from '../core/errors.js';
import { isNotFound, writeFileAtomic } from '../core/fsutil.js';
import type { PublishSettings } from '../core/settings.js';
import {
  declarationPath,
  declarationText,
  declare,
  demoName,
  markerName,
  type MemberUrls,
  memberUrlsFor,
  parseSetFile,
  unservedMembers,
  type UrlPair,
} from './manifest.js';
import { embedBlock, markerComments, type ReadmeUpdate, replaceBlock } from './readme.js';

export interface EmbedRequest {
  root: string;
  settings: PublishSettings;
  /** The manifest or declaration, read as is, and how messages name it. */
  manifestText: string;
  manifestShown: string;
  /** Where the set is served: each member's name is appended to it; null keeps a declaration's. */
  baseUrl: string | null;
  /** Members' own URLs, as `--url` gives them, over a declaration's. */
  urls?: UrlPair[];
  /** An opaque label for the declaration, such as a release tag; null keeps the one given or held. */
  release: string | null;
  /** The scenario's title, the default alt text; empty when there is none. */
  title: string;
  write: boolean;
}

export interface EmbedResult {
  name: string;
  set: string;
  baseUrl: string | null;
  urls: MemberUrls;
  marker: string;
  embed: string;
  /** Set only with `write`. */
  readme: { path: string; status: Exclude<ReadmeUpdate, 'no-markers'> } | null;
  declaration: { path: string; status: 'written' | 'unchanged' } | null;
}

/** The release label a declaration already holds, so a new set keeps it; null for none. */
function heldRelease(text: string, path: string): string | null {
  try {
    return parseSetFile(text, path).release;
  } catch (error) {
    if (!(error instanceof CliError)) {
      throw error;
    }
    return null; // a broken declaration is replaced whole
  }
}

/** Render, and with `write` place, the embed; see the module comment. */
export function embedSet(request: EmbedRequest): EmbedResult {
  const s = request.settings;
  const parsed = parseSetFile(request.manifestText, request.manifestShown);
  const baseUrl = request.baseUrl ?? parsed.baseUrl;
  const pairs = request.urls ?? [];
  const given = memberUrlsFor(parsed.manifest, pairs, true);
  const stray = pairs.filter((_, index) => !given.used.has(index));
  if (stray.length > 0) {
    throw new CliError(
      `--url ${stray.map((pair) => pair.key).join(', ')} names no member of ` +
        `${request.manifestShown}: name a member by its role (webp, gif, still, video) or file name`,
    );
  }
  const urls: MemberUrls = { ...parsed.urls, ...given.urls };
  const unserved = unservedMembers(parsed.manifest, baseUrl, urls);
  if (unserved.length > 0) {
    throw new CliError(
      `${unserved.map(([role, asset]) => `${asset.name} (${role})`).join(', ')} ` +
        `${unserved.length === 1 ? 'has' : 'have'} no URL: give the base URL the set is served ` +
        'from, or each member its own with --url <member>=<url>',
    );
  }
  const name = demoName(parsed.manifest)!;
  const marker = markerName(s.marker, name);
  const alt = s.alt ?? request.title.trim();
  if (alt === '') {
    throw new CliError(
      'the image needs alt text: pass the scenario with --settings, or set publish.alt',
    );
  }
  const embed = embedBlock(
    { manifest: parsed.manifest, baseUrl, urls, marker },
    { alt, width: s.width, linkText: s.link_text },
  );
  const result: EmbedResult = {
    name,
    set: parsed.manifest.set,
    baseUrl,
    urls,
    marker,
    embed,
    readme: null,
    declaration: null,
  };
  if (!request.write) {
    return result;
  }
  const readmeFile = join(request.root, s.readme);
  let readme: string;
  try {
    readme = readFileSync(readmeFile, 'utf8');
  } catch (error) {
    if (!isNotFound(error)) {
      throw error;
    }
    throw new CliError(
      `${s.readme} does not exist: set publish.readme to the README the demo goes in`,
      EXIT_USAGE,
      { cause: error },
    );
  }
  const replaced = replaceBlock(readme, marker, embed, s.readme);
  if (replaced.status === 'no-markers') {
    const { begin, end } = markerComments(marker);
    throw new CliError(
      `${s.readme} has no ${begin} … ${end} block: put the two markers where the demo goes, ` +
        'then run this again. Nothing was written',
    );
  }
  const path = declarationPath(s.declaration, name);
  const file = join(request.root, path);
  const before = existsSync(file) ? readFileSync(file, 'utf8') : null;
  const text = declarationText(
    declare(
      parsed.manifest,
      baseUrl,
      request.release ?? parsed.release ?? (before === null ? null : heldRelease(before, path)),
      urls,
    ),
  );
  if (before !== text) {
    writeFileAtomic(file, text);
  }
  if (replaced.status === 'updated') {
    writeFileAtomic(readmeFile, replaced.text);
  }
  result.declaration = { path, status: before === text ? 'unchanged' : 'written' };
  result.readme = { path: s.readme, status: replaced.status };
  return result;
}
