/** `vidtk check`: the README embeds the declared demos, and the hosts hold their bytes. */

import { isAbsolute, relative, resolve, sep } from 'node:path';
import type { Command } from 'commander';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { resolveSettings } from '../../core/settings.js';
import { type CheckResult, checkDemos } from '../../publish/check.js';
import { download } from '../../publish/download.js';
import { ghRunner } from '../../publish/gh.js';
import { repositoryRoot } from '../../publish/git.js';
import { context } from '../lib/context.js';
import type { Output } from '../lib/output.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface CheckOptions extends SettingsFlags {
  release?: boolean;
}

function summary(out: Output, result: CheckResult, readme: string, template: string): string {
  if (!result.ok) {
    return [out.colors.error('demo checks failed:'), ...result.problems.map((p) => `- ${p}`)].join(
      '\n',
    );
  }
  if (result.declarations.length === 0) {
    return `${out.colors.success('demo checks passed:')} no demo is declared (${template}), and ${readme} has no demo block`;
  }
  const what =
    result.declarations.length === 1
      ? `${result.declarations[0]!}'s demo`
      : `${result.declarations.length} declared demos`;
  return (
    `${out.colors.success('demo checks passed:')} the README embeds ${what} as declared, Git ` +
    `tracks no demo media${result.online ? ', and every host holds the declared bytes' : ''}`
  );
}

export function registerCheck(program: Command): void {
  const command = program
    .command('check')
    .description(
      'check that the README embeds the declared demos and Git tracks no demo media; --release also reads each host',
    )
    .argument(
      '[declaration...]',
      'declarations to check (default: every file publish.declaration names)',
    )
    .option(
      '--release',
      'also read each release or attachment and compare its sizes and digests (online)',
    );
  addSettingsOptions(command, { file: true, dryRun: false }).action(
    async (paths: string[], opts: CheckOptions, cmd: Command) => {
      const { out } = context(cmd);
      const { settings } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      const root = repositoryRoot(process.cwd());
      const inside = paths.map((path) => {
        const rel = relative(root, resolve(path));
        if (rel.startsWith('..') || isAbsolute(rel)) {
          throw new CliError(`${path} is outside the repository ${root}`);
        }
        return rel.split(sep).join('/');
      });
      const result = await checkDemos(
        {
          root,
          settings: settings.publish,
          paths: inside.length > 0 ? inside : null,
          online: opts.release ?? false,
        },
        {
          gh: ghRunner(),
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
