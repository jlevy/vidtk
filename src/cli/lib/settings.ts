/** The settings flags the commands share, and how they print resolved settings. */

import { readFileSync } from 'node:fs';
import { type Command, Option } from 'commander';
import { CHANNEL_NAMES } from '../../core/channels.js';
import { parse as parseYaml } from 'yaml';
import { CliError } from '../../core/errors.js';
import { type Override, parseOverride, type ResolvedSetting } from '../../core/settings.js';
import { integer, nonNegativeInteger, positive } from './context.js';
import type { Output } from './output.js';

export interface SettingsFlags {
  set: string[];
  channel?: string;
  settings?: string;
  fps?: number;
  scale?: number;
  margin?: number;
  fontSize?: number;
  maxBytes?: string;
  dryRun?: boolean;
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/**
 * Add `--set` and `--dry-run`, and with `render` the named capture flags. A named flag has
 * no default of its own: an unset flag leaves the file's value or the default in place.
 */
export function addSettingsOptions(
  command: Command,
  features: { file?: boolean; capture?: boolean; budget?: boolean; dryRun?: boolean } = {},
): Command {
  command
    .option(
      '--set <path=value>',
      'set any setting, repeatable (`vidtk settings` lists them)',
      collect,
      [],
    )
    .addOption(
      new Option(
        '--channel <name>',
        'apply a channel profile under the file and the flags (`vidtk channels` lists them)',
      ).choices([...CHANNEL_NAMES]),
    );
  if (features.file) {
    command.option(
      '--settings <file>',
      'read settings from a YAML file; a scenario works (its settings fields are used)',
    );
  }
  if (features.capture) {
    command
      .addOption(
        new Option('--fps <n>', 'capture frames per second (video.fps)').argParser(integer),
      )
      .addOption(
        new Option('--scale <n>', 'device pixels per CSS pixel (video.scale)').argParser(positive),
      )
      .addOption(
        new Option('--margin <px>', 'background around the window (video.margin)').argParser(
          nonNegativeInteger,
        ),
      )
      .addOption(
        new Option('--font-size <px>', 'terminal font size (terminal.font_size)').argParser(
          positive,
        ),
      );
  }
  if (features.budget) {
    command.option(
      '--max-bytes <size>',
      'warn when a delivery is larger, such as 5MB (video.<profile>.max_bytes)',
    );
  }
  if (features.dryRun ?? true) {
    command.option(
      '--dry-run',
      'print the resolved settings and where each came from; run nothing',
    );
  }
  return command;
}

/** The overrides the flags make: named flags first, so a later `--set` wins. */
export function flagOverrides(flags: SettingsFlags): Override[] {
  const named: Override[] = [];
  const add = (key: string, value: unknown): void => {
    if (value !== undefined) {
      named.push({ key, value });
    }
  };
  add('channel', flags.channel);
  add('video.fps', flags.fps);
  add('video.scale', flags.scale);
  add('video.margin', flags.margin);
  add('terminal.font_size', flags.fontSize);
  for (const profile of ['web', 'gif', 'webp', 'webm'] as const) {
    add(`video.${profile}.max_bytes`, flags.maxBytes);
  }
  return [...named, ...flags.set.map(parseOverride)];
}

/** A settings file's contents, parsed but not yet validated; empty without a file. */
export function readSettingsFile(file: string | undefined): unknown {
  if (file === undefined) {
    return {};
  }
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new CliError(`cannot read settings ${file}`);
  }
  try {
    return parseYaml(text) as unknown;
  } catch (error) {
    throw new CliError(`${file}: not valid YAML: ${(error as Error).message}`);
  }
}

const show = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** Print resolved settings: one line each, with the value and its source. */
export function printSettings(
  out: Output,
  sources: readonly ResolvedSetting[],
  extra: Record<string, unknown> = {},
): void {
  const width = Math.max(...sources.map((s) => s.key.length));
  out.result(
    { ...extra, settings: sources },
    sources
      .map(
        (s) =>
          `${s.key.padEnd(width)}  ${show(s.value)}` +
          (s.source === 'default' ? '' : `  ${out.colors.dim(`(${s.source})`)}`),
      )
      .join('\n'),
  );
}
