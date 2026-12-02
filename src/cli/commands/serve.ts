/**
 * `vidtk serve`: serve the replay page for a cast, or the GUI stage for a take, on
 * localhost. The GUI stage plays the take as `render` draws it, with a scrubber to stop on
 * any moment.
 */

import { existsSync } from 'node:fs';
import type { Command } from 'commander';
import { composeStage } from '../../core/composition.js';
import { CliError } from '../../core/errors.js';
import { resolveSettings } from '../../core/settings.js';
import { isTakeDir, takeSettings } from '../../gui/receipt.js';
import { guiCompose, startGuiStageServer } from '../../render/gui.js';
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
    .description('serve the replay page for a cast, or the stage for a GUI take, on localhost')
    .argument('<input>', 'an asciicast file, or a GUI take directory')
    .option('--port <n>', 'port (0 picks a free one)', nonNegativeInteger, 8040);
  addSettingsOptions(command, { file: true, dryRun: false }).action(
    async (input: string, opts: ServeOptions, cmd: Command) => {
      const { out } = context(cmd);
      const stopped = (): Promise<void> =>
        new Promise<void>((resolve) =>
          process.once('SIGINT', () => {
            resolve();
          }),
        );
      if (isTakeDir(input)) {
        if (opts.settings !== undefined) {
          throw new CliError(
            'a GUI take plays with the settings it was taken with; change one with --set',
          );
        }
        const { settings } = takeSettings(input, flagOverrides(opts));
        const server = await startGuiStageServer(
          input,
          composeStage(input, guiCompose(settings)),
          opts.port,
        );
        const url = `${server.url}/gui.html`;
        out.result({ url }, `serving ${out.colors.path(url)} (Ctrl-C to stop)`);
        await stopped();
        await server.close();
        return;
      }
      if (!existsSync(input)) {
        throw new CliError(`cast not found: ${input}`);
      }
      const { settings } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      await ensureFonts(out, settings.terminal.font_family);
      const server = await startStageServer(input, opts.port);
      const url = stageAddress(server.url, 'play', settings);
      out.result({ url }, `serving ${out.colors.path(url)} (Ctrl-C to stop)`);
      await stopped();
      await server.close();
    },
  );
}
