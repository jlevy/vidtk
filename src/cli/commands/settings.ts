/** `vidtk settings`: every setting, its resolved value, and where the value came from. */

import type { Command } from 'commander';
import { resolveSettings } from '../../core/settings.js';
import { context } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

export function registerSettings(program: Command): void {
  const command = program
    .command('settings')
    .description('list every setting with its value and source (flag, file, channel, or default)')
    .argument('[file]', 'a scenario or settings YAML file');
  addSettingsOptions(command, { capture: true, budget: true, dryRun: false }).action(
    (file: string | undefined, opts: SettingsFlags, cmd: Command) => {
      const { out } = context(cmd);
      const { sources } = resolveSettings(readSettingsFile(file), flagOverrides(opts), file);
      printSettings(out, sources);
    },
  );
}
