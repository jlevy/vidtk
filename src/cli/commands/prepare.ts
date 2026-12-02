/** `vidtk prepare`: a demo's deliveries as a content-addressed set, and how to publish it. */

import { relative, resolve } from 'node:path';
import type { Command } from 'commander';
import { CliError } from '../../core/errors.js';
import { resolveSettings } from '../../core/settings.js';
import { isBaseUrl } from '../../publish/manifest.js';
import {
  githubLocation,
  githubReleaseBase,
  type PrepareResult,
  prepareSet,
  type SetLocation,
} from '../../publish/prepare.js';
import { formatBytes } from '../../verify/budget.js';
import { context, stem } from '../lib/context.js';
import type { Output } from '../lib/output.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface PrepareOptions extends SettingsFlags {
  out: string;
  baseUrl?: string;
  releaseUrl?: string;
  repo?: string;
  tag?: string;
  release?: string;
}

/** The iterate loop, as `vidtk --help` and `prepare --help` state it. */
export const LOOP_HELP =
  'Publishing loop: prepare → upload the set to any host → check <base-url> →\n' +
  'embed --write → commit; later, `referenced --unreferenced` lists old sets to\n' +
  'prune. vidtk talks to no host: prepare prints each step as a command, and\n' +
  '`vidtk guide github` gives the gh ones.';

/** Where the flags say the set will be served, or null when they do not say. */
function location(opts: PrepareOptions): SetLocation | null {
  const given = [opts.baseUrl, opts.releaseUrl, opts.repo ?? opts.tag].filter(
    (v) => v !== undefined,
  );
  if (given.length > 1) {
    throw new CliError('name the host once: --base-url, --release-url, or --repo with --tag');
  }
  const label = opts.release ?? null;
  if (opts.releaseUrl !== undefined) {
    const github = githubLocation(opts.releaseUrl);
    if (github === null) {
      throw new CliError(
        `--release-url takes a GitHub release's page, https://github.com/<owner>/<repo>/releases/tag/<tag>; got ${opts.releaseUrl}`,
      );
    }
    return { ...github, release: label ?? github.release };
  }
  if (opts.repo !== undefined || opts.tag !== undefined) {
    if (opts.repo === undefined || opts.tag === undefined) {
      throw new CliError('--repo and --tag go together: the release is <owner>/<repo> at <tag>');
    }
    const github = githubLocation(githubReleaseBase(opts.repo, opts.tag));
    if (github === null) {
      throw new CliError(
        `--repo takes <owner>/<repo> and --tag a tag; got ${opts.repo} and ${opts.tag}`,
      );
    }
    return { ...github, release: label ?? github.release };
  }
  if (opts.baseUrl !== undefined) {
    if (!isBaseUrl(opts.baseUrl)) {
      throw new CliError(
        `--base-url takes an absolute http(s) URL ending in /, which each file's name is appended to; got ${opts.baseUrl}`,
      );
    }
    const github = githubLocation(opts.baseUrl);
    return github === null
      ? { baseUrl: opts.baseUrl, release: label, github: null }
      : { ...github, release: label ?? github.release };
  }
  return null;
}

/** A size as the summary shows it; fixtures are smaller than a kilobyte. */
const sizeText = (bytes: number): string => (bytes < 1e3 ? `${bytes} B` : formatBytes(bytes));

function summary(out: Output, result: PrepareResult): string {
  const width = Math.max(...result.members.map((m) => m.name.length));
  const lines = [
    `${out.colors.success('prepared')} set ${result.set} of ${result.name} in ${out.colors.path(result.dir)}`,
    ...result.members.map(
      (m) =>
        `  ${m.name.padEnd(width)}  ${sizeText(m.size).padStart(8)}  ${m.action === 'written' ? 'written' : 'unchanged'}`,
    ),
    `the <img> shows the ${result.fallback.role}: ${result.fallback.reason}`,
    '',
    'Next steps (vidtk runs none of them):',
  ];
  result.next.forEach((step, index) => {
    lines.push(`${index + 1}. ${step.step}: ${step.what}`);
    if (step.command !== null) {
      lines.push(`   ${step.command}`);
    }
  });
  return lines.join('\n');
}

export function registerPrepare(program: Command): void {
  const command = program
    .command('prepare')
    .description(
      'copy a demo’s deliveries to a content-addressed set with its manifest, and print the steps that publish it',
    )
    .argument(
      '<scenario>',
      'the scenario `make` delivered from; it names the files and holds settings',
    )
    .option('--out <dir>', 'where `make` wrote the deliveries; the set goes in its sets/', 'out')
    .option('--base-url <url>', 'where the set will be served, for the printed steps')
    .option(
      '--release-url <url>',
      'a GitHub release’s page, for gh steps (https://github.com/<owner>/<repo>/releases/tag/<tag>)',
    )
    .option('--repo <owner/repo>', 'with --tag: the GitHub release, for gh steps')
    .option('--tag <tag>', 'with --repo: the release’s tag')
    .option('--release <label>', 'a label the declaration keeps, such as a tag (default: the tag)')
    .addHelpText('after', `\n${LOOP_HELP}`);
  addSettingsOptions(command, { dryRun: false }).action(
    (scenarioFile: string, opts: PrepareOptions, cmd: Command) => {
      const { out } = context(cmd);
      const where = location(opts);
      const { settings } = resolveSettings(
        readSettingsFile(scenarioFile),
        flagOverrides(opts),
        scenarioFile,
      );
      const cwd = process.cwd();
      const result = prepareSet({
        outDir: resolve(opts.out),
        stem: stem(scenarioFile),
        settings: settings.publish,
        gifBudget: settings.video.gif.max_bytes,
        location: where,
        scenario: scenarioFile,
        shown: (path) => relative(cwd, path) || '.',
      });
      for (const warning of result.warnings) {
        out.warn(warning);
      }
      out.result(result, summary(out, result));
    },
  );
}
