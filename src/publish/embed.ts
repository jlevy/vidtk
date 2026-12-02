/**
 * `vidtk embed`: the `<picture>` embed of a prepared set served from a base URL, and,
 * with `write`, the README's demo block replaced by it and the declaration written. It
 * reads no host: run `vidtk check <base-url> --manifest <manifest>` first, and chain the two
 * with `&&` so the README changes only once the host holds the whole set.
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
  parseSetFile,
} from './manifest.js';
import { embedBlock, markerComments, type ReadmeUpdate, replaceBlock } from './readme.js';

export interface EmbedRequest {
  root: string;
  settings: PublishSettings;
  /** The manifest or declaration, read as is, and how messages name it. */
  manifestText: string;
  manifestShown: string;
  /** Where the set is served: each member's name is appended to it. */
  baseUrl: string;
  /** An opaque label for the declaration, such as a release tag; null keeps the one given or held. */
  release: string | null;
  /** The scenario's title, the default alt text; empty when there is none. */
  title: string;
  write: boolean;
}

export interface EmbedResult {
  name: string;
  set: string;
  baseUrl: string;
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
  const { baseUrl } = request;
  const name = demoName(parsed.manifest)!;
  const marker = markerName(s.marker, name);
  const alt = s.alt ?? request.title.trim();
  if (alt === '') {
    throw new CliError(
      'the image needs alt text: pass the scenario with --settings, or set publish.alt',
    );
  }
  const embed = embedBlock(
    { manifest: parsed.manifest, baseUrl, marker },
    { alt, width: s.width, linkText: s.link_text },
  );
  const result: EmbedResult = {
    name,
    set: parsed.manifest.set,
    baseUrl,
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
