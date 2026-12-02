/** `vidtk publish`: attach a demo's README files to a release or an issue, and embed them. */

import { resolve } from 'node:path';
import { type Command, Option } from 'commander';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import {
  type Override,
  PUBLISH_HOSTS,
  type PublishHost,
  resolveSettings,
} from '../../core/settings.js';
import { download } from '../../publish/download.js';
import { ghRunner } from '../../publish/gh.js';
import { repositoryRoot } from '../../publish/git.js';
import {
  planPublish,
  type PublishRequest,
  type PublishResult,
  publishDemo,
} from '../../publish/publish.js';
import { markerComments } from '../../publish/readme.js';
import { formatBytes } from '../../verify/budget.js';
import { context, integer, stem } from '../lib/context.js';
import type { Output } from '../lib/output.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface PublishOptions extends SettingsFlags {
  release?: string;
  host?: PublishHost;
  issue?: number;
  repo?: string;
  out: string;
}

/** The named flags as overrides, before any `--set`, which wins. */
function publishOverrides(opts: PublishOptions): Override[] {
  const named: Override[] = [];
  if (opts.host !== undefined) {
    named.push({ key: 'publish.host', value: opts.host });
  }
  if (opts.issue !== undefined) {
    named.push({ key: 'publish.issue', value: opts.issue });
  }
  if (opts.repo !== undefined) {
    named.push({ key: 'publish.repo', value: opts.repo });
  }
  return [...named, ...flagOverrides(opts)];
}

const ACTIONS = { uploaded: 'uploaded', present: 'already attached', reused: 'reused' } as const;
/** A size as the summary shows it; fixtures are smaller than a kilobyte. */
const sizeText = (bytes: number): string => (bytes < 1e3 ? `${bytes} B` : formatBytes(bytes));

function summary(out: Output, result: PublishResult): string {
  const where =
    result.host === 'release'
      ? `${result.draft ? 'the draft release' : 'release'} ${result.release!} of ${result.repo}`
      : `issue ${result.issue!} of ${result.repo}`;
  const width = Math.max(...result.assets.map((a) => a.name.length));
  const lines = [
    `${out.colors.success('published')} to ${where}`,
    ...result.assets.map(
      (a) => `  ${a.name.padEnd(width)}  ${sizeText(a.size).padStart(8)}  ${ACTIONS[a.action]}`,
    ),
    `the <img> shows the ${result.fallback.role}: ${result.fallback.reason}`,
  ];
  if (result.draft) {
    lines.push(
      `${out.colors.error('not declared:')} ${result.release!} is a draft, so its assets are not ` +
        'public. Publish the release, then run vidtk publish again to write the declaration ' +
        'and the README.',
    );
    return lines.join('\n');
  }
  const declaration = result.declaration!;
  const readme = result.readme!;
  const path = out.colors.path;
  lines.push(
    declaration.status === 'written'
      ? `wrote ${path(declaration.path)}`
      : `${path(declaration.path)} is unchanged`,
  );
  if (readme.status !== 'no-markers') {
    lines.push(
      readme.status === 'updated'
        ? `updated the demo in ${path(readme.path)}`
        : `${path(readme.path)} is unchanged`,
    );
  } else {
    const { begin } = markerComments(result.marker);
    lines.push(
      '',
      `${readme.path} has no ${begin} block. Put this where the demo goes, then run vidtk check:`,
      '',
      result.embed,
    );
  }
  return lines.join('\n');
}

export function registerPublish(program: Command): void {
  const command = program
    .command('publish')
    .description(
      'attach the README images and MP4 to a release or an issue, then write the declaration and the README embed',
    )
    .argument(
      '<scenario>',
      'the scenario `make` delivered from; it names the files and holds settings',
    )
    .option('--release <tag>', 'the release to attach to, draft or published (--host release)')
    .addOption(
      new Option('--host <host>', 'where the files go (publish.host)').choices([...PUBLISH_HOSTS]),
    )
    .addOption(
      new Option(
        '--issue <n>',
        'the issue whose comment takes the files (publish.issue)',
      ).argParser(integer),
    )
    .option('--repo <owner/repo>', 'the repository (publish.repo; default: the one gh resolves)')
    .option('--out <dir>', 'where `make` wrote the deliveries', 'out');
  addSettingsOptions(command).action(
    async (scenarioFile: string, opts: PublishOptions, cmd: Command) => {
      const { out } = context(cmd);
      const raw = readSettingsFile(scenarioFile);
      const { settings, sources } = resolveSettings(raw, publishOverrides(opts), scenarioFile);
      const title =
        typeof raw === 'object' && raw !== null && 'title' in raw && typeof raw.title === 'string'
          ? raw.title
          : '';
      const request: PublishRequest = {
        root: repositoryRoot(process.cwd()),
        outDir: resolve(opts.out),
        stem: stem(scenarioFile),
        title,
        settings: settings.publish,
        gifBudget: settings.video.gif.max_bytes,
        release: opts.release ?? null,
      };
      if (opts.dryRun) {
        const plan = planPublish(request);
        const shown = sources.filter(
          (s) => s.key.startsWith('publish.') || s.key === 'video.gif.max_bytes',
        );
        out.result(
          {
            files: plan.files.map(({ role, name, size, sha256 }) => ({ role, name, size, sha256 })),
            fallback: { role: plan.fallback.role, reason: plan.fallback.reason },
            declaration: plan.declarationPath,
            marker: plan.marker,
            settings: shown,
          },
          [
            `would publish ${plan.files.map((f) => f.name).join(', ')} ` +
              `(the <img> shows the ${plan.fallback.role}: ${plan.fallback.reason})`,
            `and write ${plan.declarationPath} and the ${markerComments(plan.marker).begin} block in ${settings.publish.readme}`,
            ...shown.map(
              (s) =>
                `  ${s.key.padEnd(24)}  ${typeof s.value === 'string' ? s.value : JSON.stringify(s.value)}` +
                (s.source === 'default' ? '' : `  ${out.colors.dim(`(${s.source})`)}`),
            ),
          ].join('\n'),
        );
        return;
      }
      const result = await publishDemo(request, {
        gh: ghRunner(),
        download,
        onProgress: (message) => {
          out.note(message);
        },
      });
      for (const warning of result.warnings) {
        out.warn(warning);
      }
      out.result(result, summary(out, result));
      if (result.draft) {
        process.exitCode = EXIT_CHECK_FAILED;
      }
    },
  );
}
