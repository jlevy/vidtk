/** `vidtk serve`: serve the replay page for a cast on localhost. */

import { existsSync } from 'node:fs';
import type { Command } from 'commander';
import { CliError } from '../../core/errors.js';
import { resolveSettings } from '../../core/settings.js';
import { stageAddress, startStageServer } from '../../render/server.js';
import { context, ensureFonts, nonNegativeInteger } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface ServeOptions extends SettingsFlags {
  port: number;
}

export function registerServe(program: Command): void {
  const command = program
    .command('serve')
    .description('serve the replay page for a cast on localhost')
    .argument('<cast>', 'asciicast file')
    .option('--port <n>', 'port (0 picks a free one)', nonNegativeInteger, 8040);
  addSettingsOptions(command, { file: true, dryRun: false }).action(
    async (cast: string, opts: ServeOptions, cmd: Command) => {
      const { out } = context(cmd);
      if (!existsSync(cast)) {
        throw new CliError(`cast not found: ${cast}`);
      }
      const { settings } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      await ensureFonts(out, settings.terminal.font_family);
      const server = await startStageServer(cast, opts.port);
      const url = stageAddress(server.url, 'play', settings);
      out.result({ url }, `serving ${out.colors.path(url)} (Ctrl-C to stop)`);
      await new Promise<void>((resolve) =>
        process.once('SIGINT', () => {
          resolve();
        }),
      );
      await server.close();
    },
  );
}
