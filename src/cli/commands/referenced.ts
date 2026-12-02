/** `vidtk referenced`: the demo sets files name, and with --unreferenced the ones to prune. */

import { readFileSync, statSync } from 'node:fs';
import type { Command } from 'commander';
import { CliError, EXIT_USAGE } from '../../core/errors.js';
import { isNotFound } from '../../core/fsutil.js';
import { resolveSettings } from '../../core/settings.js';
import { findRepositoryRoot } from '../../publish/git.js';
import {
  declaredUrls,
  referencedSets,
  type SetRef,
  setsInDirectory,
  setsInListing,
  unreferencedSets,
} from '../../publish/referenced.js';
import { context } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface ReferencedOptions extends SettingsFlags {
  unreferenced?: string;
}

function readInput(path: string): string {
  try {
    return readFileSync(path === '-' ? 0 : path, 'utf8');
  } catch (error) {
    if (!isNotFound(error)) {
      throw error;
    }
    throw new CliError(`${path} does not exist: name a file, or - for standard input`, EXIT_USAGE, {
      cause: error,
    });
  }
}

/** The sets a directory of manifests or a listing names, and the names that only look like one. */
function knownSets(source: string, idLength: number): { sets: SetRef[]; unconfirmed: SetRef[] } {
  if (source !== '-' && statSync(source, { throwIfNoEntry: false })?.isDirectory()) {
    return { sets: setsInDirectory(source), unconfirmed: [] };
  }
  return setsInListing(readInput(source), idLength);
}

export function registerReferenced(program: Command): void {
  const command = program
    .command('referenced')
    .description(
      'list the demo sets the files name where a reader sees them; --unreferenced lists the files of known sets none of them names, to prune',
    )
    .argument(
      '<file...>',
      'the files that keep a set, such as README.md as the default branch has it',
    )
    .option(
      '--unreferenced <source>',
      'the known sets: a directory of manifests (out/sets), or a host’s listing of file names or URLs, one per line (- reads standard input)',
    );
  addSettingsOptions(command, { file: true, dryRun: false }).action(
    (files: string[], opts: ReferencedOptions, cmd: Command) => {
      const { out } = context(cmd);
      if (opts.unreferenced === '-' && files.includes('-')) {
        throw new CliError('only one input can be standard input');
      }
      const { settings } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      const idLength = settings.publish.set_id_length;
      // Members served from their own URLs are known by the committed declarations.
      const root = findRepositoryRoot(process.cwd());
      const declared =
        root === null
          ? { urls: [], warnings: [] }
          : declaredUrls(root, settings.publish.declaration);
      const referenced = referencedSets(files.map(readInput).join('\n'), idLength, declared.urls);
      if (opts.unreferenced === undefined) {
        for (const warning of declared.warnings) {
          out.warn(warning);
        }
        out.resultLines(
          { referenced, warnings: declared.warnings },
          referenced.map((ref) => ref.key),
        );
        return;
      }
      const known = knownSets(opts.unreferenced, idLength);
      const warnings = [...declared.warnings];
      warnings.push(
        ...known.unconfirmed.map(
          (ref) =>
            `${ref.files.join(', ')} ${ref.files.length === 1 ? 'looks' : 'look'} like set ${ref.key}, but its manifest is not listed, so ` +
            `${ref.files.length === 1 ? 'it is' : 'they are'} not offered for pruning`,
        ),
      );
      if (referenced.length === 0 && known.sets.length > 0) {
        warnings.push(
          `${files.join(', ')} name no demo set, so every known set is listed: check that these ` +
            'are the files that embed the demo',
        );
      }
      for (const warning of warnings) {
        out.warn(warning);
      }
      const unreferenced = unreferencedSets(referenced, known.sets);
      out.resultLines(
        { referenced, unreferenced, warnings },
        unreferenced.flatMap((ref) => ref.files),
      );
    },
  );
}
