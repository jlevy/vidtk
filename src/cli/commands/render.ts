/** `vidtk render`: capture a cast through the stage page and deliver one profile. */

import { type Command, Option } from 'commander';
import { PROFILE_NAMES, PROFILES, type ProfileName } from '../../core/profiles.js';
import { resolveSettings } from '../../core/settings.js';
import { render } from '../../render/capture.js';
import { limitWarnings, sizeWarnings } from '../../verify/limits.js';
import { context, ensureFonts } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface RenderOptions extends SettingsFlags {
  output?: string;
  profile: ProfileName;
  master?: string;
  chrome?: string;
}

export function registerRender(program: Command): void {
  const command = program
    .command('render')
    .description('capture a cast through the stage page and deliver one profile')
    .argument('<cast>', 'asciicast v2 or v3 file')
    .option(
      '-o, --output <video>',
      'video to write (default: the cast name with the profile extension)',
    )
    .addOption(
      new Option('--profile <name>', 'encoding profile').choices([...PROFILE_NAMES]).default('web'),
    )
    .option('--master <path>', 'also keep the lossless master here (for verify)')
    .option(
      '--chrome <path>',
      'Chrome executable (default: CHROME_PATH, then the usual install places)',
    );
  addSettingsOptions(command, { file: true, capture: true, budget: true }).action(
    async (cast: string, opts: RenderOptions, cmd: Command) => {
      const { out } = context(cmd);
      const { settings, sources } = resolveSettings(
        readSettingsFile(opts.settings),
        flagOverrides(opts),
        opts.settings,
      );
      if (opts.dryRun) {
        printSettings(out, sources);
        return;
      }
      const chosen = PROFILES[opts.profile];
      const video = opts.output ?? cast.replace(/\.cast$/, '') + chosen.extension;
      await ensureFonts(out, settings.terminal.font_family);
      out.note(`rendering ${cast} with the ${chosen.name} profile`);
      const receipt = await render(cast, video, {
        profile: opts.profile,
        settings,
        sources,
        ...(opts.master === undefined ? {} : { masterPath: opts.master }),
        ...(opts.chrome === undefined ? {} : { chromePath: opts.chrome }),
        onProgress: (done, total) => {
          out.note(`  frame ${done} / ${total}`);
        },
      });
      if (receipt.size.advice) {
        out.warn(`${video}: ${receipt.size.advice}`);
      }
      const limits = [
        ...limitWarnings(receipt.capture, settings.limits),
        ...sizeWarnings(receipt.stream, settings.limits, opts.profile),
      ];
      for (const warning of limits) {
        out.warn(`${video}: ${warning}`);
      }
      const c = receipt.capture;
      const level = receipt.stream.level ? `, level ${receipt.stream.level}` : '';
      out.result(
        { ...receipt, limits },
        `${out.colors.success('rendered')} ${out.colors.path(video)} ${c.width}x${c.height}, ${(c.frames / c.fps).toFixed(1)} s, ` +
          `${c.screenshots} screenshots for ${c.frames} frames${level}`,
      );
    },
  );
}
