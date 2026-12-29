/** What every command handler starts from: the global options and an output for them. */

import { basename, extname } from 'node:path';
import { type Command, InvalidArgumentError } from 'commander';
import { FONT_FAMILY, fetchFonts, fontsDir, missingFaces } from '../../render/fonts.js';
import { createOutput, type GlobalOptions, type Output } from './output.js';

export interface Context {
  options: GlobalOptions;
  out: Output;
}

export function context(command: Command): Context {
  const o = command.optsWithGlobals<Partial<GlobalOptions>>();
  const options: GlobalOptions = {
    json: o.json ?? false,
    quiet: o.quiet ?? false,
    verbose: (o.verbose ?? false) || (o.debug ?? false),
    debug: o.debug ?? false,
    color: o.color ?? 'auto',
  };
  return { options, out: createOutput(options) };
}

/** Compound scenario suffixes stripped in full so `demo.vidtk.md` delivers `demo.mp4`. */
const VIDTK_SUFFIX = /\.vidtk\.(?:md|markdown|ya?ml)$/i;

/**
 * A file's base name without its directory or extension. Strips compound Vidtk scenario
 * suffixes (`.vidtk.md`, `.vidtk.markdown`, `.vidtk.yaml`, `.vidtk.yml`) as a unit when
 * a non-empty name precedes `.vidtk.`.
 */
export const stem = (path: string): string => {
  const name = basename(path);
  const stripped = name.replace(VIDTK_SUFFIX, '');
  if (stripped.length > 0 && stripped !== name) {
    return stripped;
  }
  return basename(path, extname(path));
};

/** Commander option parsers that refuse what they cannot parse. */
export function integer(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n <= 0) {
    throw new InvalidArgumentError(`expected a positive integer, got ${value}`);
  }
  return n;
}

export function positive(value: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw new InvalidArgumentError(`expected a positive number, got ${value}`);
  }
  return n;
}

export function nonNegativeInteger(value: string): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) {
    throw new InvalidArgumentError(`expected a whole number, got ${value}`);
  }
  return n;
}

/**
 * Fetch any missing stage font into the user cache, saying so, before a render or a
 * replay. Another family is the user's to install, so nothing is fetched for it.
 */
export async function ensureFonts(out: Output, family: string = FONT_FAMILY): Promise<void> {
  if (family !== FONT_FAMILY || missingFaces().length === 0) {
    return;
  }
  out.note(`fetching the stage fonts into ${fontsDir()}`);
  await fetchFonts();
}
