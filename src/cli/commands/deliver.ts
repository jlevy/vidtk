/** `vidtk deliver`: derive another delivery from a kept master, without capturing again. */

import { dirname } from 'node:path';
import { type Command, Option } from 'commander';
import { DELIVERY_NAMES, type DeliveryName } from '../../core/profiles.js';
import { sourceState } from '../../core/provenance.js';
import { resolveSettings } from '../../core/settings.js';
import { deliver, masterInfo, writeRenderReceipt } from '../../render/capture.js';
import { limitWarnings, sizeWarnings } from '../../verify/limits.js';
import { context, integer } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  readSettingsFile,
  type SettingsFlags,
} from '../lib/settings.js';

interface DeliverOptions extends SettingsFlags {
  output: string;
  profile: DeliveryName;
  cast?: string;
}

export function registerDeliver(program: Command): void {
  const command = program
    .command('deliver')
    .description('derive another delivery (web MP4, GIF, WebP, WebM, still) from a kept master')
    .argument('<master>', 'a lossless master from `render --master` or `make`')
    .requiredOption('-o, --output <video>', 'video to write')
    .addOption(
      new Option('--profile <name>', 'delivery profile')
        .choices([...DELIVERY_NAMES])
        .default('web'),
    )
    .option('--cast <cast>', 'the cast the master came from, for the receipt')
    .addOption(
      new Option('--scale <n>', 'the scale the master was captured at (video.scale)').argParser(
        integer,
      ),
    );
  addSettingsOptions(command, { file: true, budget: true }).action(
    async (master: string, opts: DeliverOptions, cmd: Command) => {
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
      // The master holds pixels, not CSS pixels: `video.scale` says how many per CSS pixel.
      const info = masterInfo(master, settings.video.scale);
      const source = opts.cast === undefined ? null : sourceState(dirname(opts.cast));
      const args = await deliver(info, opts.output, opts.profile, settings.video);
      const receipt = writeRenderReceipt(
        opts.cast ?? null,
        opts.output,
        opts.profile,
        info,
        args,
        true,
        source,
        sources,
      );
      if (receipt.size.advice) {
        out.warn(`${opts.output}: ${receipt.size.advice}`);
      }
      const limits = [
        ...limitWarnings(info, settings.limits),
        ...sizeWarnings(receipt.stream, settings.limits, opts.profile),
      ];
      for (const warning of limits) {
        out.warn(`${opts.output}: ${warning}`);
      }
      out.result(
        { ...receipt, limits },
        `${out.colors.success('delivered')} ${out.colors.path(opts.output)} from ${out.colors.path(master)}`,
      );
    },
  );
}
