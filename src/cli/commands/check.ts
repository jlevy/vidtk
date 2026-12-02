/**
 * `vidtk check`: the README embeds the declared demo sets, and, given a base URL or
 * `--remote`, the host serves each set whole.
 */

import type { Command } from 'commander';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { resolveSettings } from '../../core/settings.js';
import { type CheckResult, checkSets } from '../../publish/check.js';
import { download } from '../../publish/download.js';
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

interface CheckOptions extends SettingsFlags {
  manifest: string[];
  url: string[];
  remote?: boolean;
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

function summary(out: Output, result: CheckResult, readme: string, template: string): string {
  const lines = result.ok
    ? [
        `${out.colors.success('demo checks passed:')} ${
          result.checked.length === 0
            ? `no demo set is declared (${template}), and ${readme} has no demo block`
            : result.checked.join(', ')
        }`,
      ]
    : [out.colors.error('demo checks failed:'), ...result.problems.map((p) => `- ${p}`)];
  for (const remote of result.remote) {
    lines.push(`${remote.path}: ${remote.verdict} at ${remote.baseUrl ?? 'its member URLs'}`);
    for (const member of remote.members) {
      const got =
        member.status === null
          ? 'no answer'
          : `HTTP ${member.status}${member.contentType ? ` ${member.contentType}` : ''}${
              member.redirectedTo === null ? '' : ' after a redirect'
            }`;
      lines.push(`  ${member.state === 'ok' ? '✓' : '✗'} ${member.name}  ${got}`);
    }
  }
  lines.push(...result.notes.map((n) => `note: ${n}`));
  return lines.join('\n');
}

export function registerCheck(program: Command): void {
  const command = program
    .command('check')
    .description(
      'check the README embeds the declared demo sets and Git tracks no demo media; with a base URL or --remote, read each set from its host, all or none',
    )
    .argument('[base-url]', 'read the sets from here instead of each declaration’s base_url')
    .option(
      '--manifest <file>',
      'check this manifest or declaration on its host instead of the committed ones, repeatable',
      collect,
      [],
    )
    .option(
      '--url <member>=<url>',
      'with --manifest: a member’s own URL, over <base-url><name>; the member is webp, gif, still, video, or its file name; repeatable',
      collect,
      [],
    )
    .option('--remote', 'also read each committed set from its declared URLs');

  addSettingsOptions(command, { file: true, dryRun: false }).action(
    async (baseUrl: string | undefined, opts: CheckOptions, cmd: Command) => {
      const { out } = context(cmd);
      if (baseUrl !== undefined && !isBaseUrl(baseUrl)) {
        throw new CliError(
          `<base-url> is an absolute http(s) URL ending in /, which each file's name is appended to; got ${baseUrl}`,
        );
      }
      const urls = parseUrlPairs(opts.url);
      if (urls.length > 0 && opts.manifest.length === 0) {
        throw new CliError(
          '--url goes with --manifest: the committed declarations hold their own URLs',
        );
      }
      const { settings } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      // Named manifests are read from where the caller is; committed ones from the repository.
      const named = opts.manifest.length > 0;
      const result = await checkSets(
        {
          root: named ? process.cwd() : repositoryRoot(process.cwd()),
          settings: settings.publish,
          sets: named ? opts.manifest : null,
          baseUrl: baseUrl ?? null,
          urls,
          remote: opts.remote ?? false,
        },
        {
          download,
          onProgress: (message) => {
            out.note(message);
          },
        },
      );
      out.result(
        result,
        summary(out, result, settings.publish.readme, settings.publish.declaration),
      );
      if (!result.ok) {
        process.exitCode = EXIT_CHECK_FAILED;
      }
    },
  );
}
