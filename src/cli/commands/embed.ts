/** `vidtk embed`: the README embed of a prepared set, and with --write the README and declaration. */

import { readFileSync } from 'node:fs';
import type { Command } from 'commander';
import { CliError, EXIT_USAGE } from '../../core/errors.js';
import { isNotFound } from '../../core/fsutil.js';
import { resolveSettings } from '../../core/settings.js';
import { type EmbedResult, embedSet } from '../../publish/embed.js';
import { repositoryRoot } from '../../publish/git.js';
import { isBaseUrl, parseUrlPairs } from '../../publish/manifest.js';
import { context } from '../lib/context.js';
import type { Output } from '../lib/output.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface EmbedOptions extends SettingsFlags {
  manifest: string;
  url: string[];
  write?: boolean;
  release?: string;
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** A scenario's `title`, the default alt text, or empty. */
export function scenarioTitle(raw: unknown): string {
  return typeof raw === 'object' && raw !== null && 'title' in raw && typeof raw.title === 'string'
    ? raw.title
    : '';
}

function summary(out: Output, result: EmbedResult): string {
  if (result.readme === null || result.declaration === null) {
    return result.embed;
  }
  const path = out.colors.path;
  return [
    result.readme.status === 'updated'
      ? `${out.colors.success('embedded')} set ${result.set} of ${result.name} in ${path(result.readme.path)}`
      : `${path(result.readme.path)} already embeds set ${result.set} of ${result.name}`,
    result.declaration.status === 'written'
      ? `wrote ${path(result.declaration.path)}`
      : `${path(result.declaration.path)} is unchanged`,
  ].join('\n');
}

export function registerEmbed(program: Command): void {
  const command = program
    .command('embed')
    .description(
      'print the README embed of a prepared set; --write puts it in the README’s demo block and writes the declaration',
    )
    .argument(
      '[base-url]',
      'where the set is served: each file’s name is appended to it; a declaration’s own by default',
    )
    .requiredOption('--manifest <file>', 'the set’s manifest from prepare, or a declaration')
    .option(
      '--url <member>=<url>',
      'a member’s own URL, over <base-url><name>, for a host that names each upload itself; the member is webp, gif, still, video, or its file name; repeatable',
      collect,
      [],
    )
    .option(
      '--write',
      'replace the README’s demo block and write the declaration; run `vidtk check <base-url> --manifest <file> &&` first',
    )
    .option('--release <label>', 'a label the declaration keeps, such as a release tag');
  addSettingsOptions(command, { file: true, dryRun: false }).action(
    (baseUrl: string | undefined, opts: EmbedOptions, cmd: Command) => {
      const manifestFile = opts.manifest;
      const { out } = context(cmd);
      const urls = parseUrlPairs(opts.url);
      if (baseUrl !== undefined && !isBaseUrl(baseUrl)) {
        throw new CliError(
          `<base-url> is an absolute http(s) URL ending in /, which each file's name is appended to; got ${baseUrl}`,
        );
      }
      const raw = readSettingsFile(opts.settings);
      const { settings } = resolveSettings(raw, flagOverrides(opts), opts.settings);
      let text: string;
      try {
        text = readFileSync(manifestFile, 'utf8');
      } catch (error) {
        if (!isNotFound(error)) {
          throw error;
        }
        throw new CliError(
          `${manifestFile} does not exist: name the manifest prepare wrote (out/sets/<demo>-<set id>.json)`,
          EXIT_USAGE,
          { cause: error },
        );
      }
      const result = embedSet({
        root: opts.write ? repositoryRoot(process.cwd()) : process.cwd(),
        settings: settings.publish,
        manifestText: text,
        manifestShown: manifestFile,
        baseUrl: baseUrl ?? null,
        urls,
        release: opts.release ?? null,
        title: scenarioTitle(raw),
        write: opts.write ?? false,
      });
      out.result(result, summary(out, result));
    },
  );
}
