/**
 * `vidtk render`: capture a cast or a GUI take through its stage page and deliver one
 * profile.
 */

import { rmSync } from 'node:fs';
import { type Command, Option } from 'commander';
import { temporarySibling } from '../../core/fsutil.js';
import { PROFILE_NAMES, PROFILES, type ProfileName } from '../../core/profiles.js';
import { type ResolvedSetting, resolveSettings, type Settings } from '../../core/settings.js';
import { findProgram, requireEncoderFor } from '../../core/tools.js';
import { isTakeDir, readTakeReceipt, takeBase, takeSettings } from '../../gui/receipt.js';
import { render } from '../../render/capture.js';
import {
  compositePath,
  deliverGui,
  type GuiRenderReceipt,
  type GuiRenderRequest,
  renderGuiMasterFile,
  stillGui,
} from '../../render/gui.js';
import { limitWarnings, sizeWarnings } from '../../verify/limits.js';
import { context, ensureFonts } from '../lib/context.js';
import type { Output } from '../lib/output.js';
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
    .description('capture a cast or a GUI take through its stage page and deliver one profile')
    .argument('<input>', 'an asciicast v2 or v3 file, or a GUI take directory from `take`')
    .option(
      '-o, --output <video>',
      'video to write (default: the input name with the profile extension)',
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
    async (input: string, opts: RenderOptions, cmd: Command) => {
      const { out } = context(cmd);
      if (isTakeDir(input)) {
        await renderTake(out, input, opts);
        return;
      }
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
      const video = opts.output ?? input.replace(/\.cast$/, '') + chosen.extension;
      await ensureFonts(out, settings.terminal.font_family);
      out.note(`rendering ${input} with the ${chosen.name} profile`);
      const receipt = await render(input, video, {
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

/** The request a GUI render makes of `settings`, with Chrome and progress. */
export function guiRequest(
  out: Output,
  settings: Settings,
  sources: readonly ResolvedSetting[],
  chrome: string | undefined,
): GuiRenderRequest {
  return {
    settings,
    sources,
    ...(chrome === undefined ? {} : { executable: chrome }),
    onProgress: (done, total) => {
      if (done === total || done % 60 === 0) {
        out.note(`  frame ${done} / ${total}`);
      }
    },
  };
}

/**
 * Render a GUI take: the master, the still, or a delivery derived from a master kept at
 * `--master` or made for it and removed after. Defaults to the settings the take was made
 * with (`receipt.json`); `--settings <file>` loads settings from a scenario or settings
 * YAML file instead so stage styling or delivery settings can be iterated without filming
 * again.
 */
async function renderTake(out: Output, takeDir: string, opts: RenderOptions): Promise<void> {
  const { settings, sources } =
    opts.settings === undefined
      ? takeSettings(takeDir, flagOverrides(opts))
      : (() => {
          readTakeReceipt(takeDir);
          return resolveSettings(
            readSettingsFile(opts.settings),
            flagOverrides(opts),
            opts.settings,
          );
        })();
  if (opts.dryRun) {
    printSettings(out, sources);
    return;
  }
  const request = guiRequest(out, settings, sources, opts.chrome);
  const chosen = PROFILES[opts.profile];
  // A master is named for what it is, so `verify` finds the web MP4 beside it.
  const video =
    opts.output ??
    takeBase(takeDir) + (opts.profile === 'master' ? '.master.mp4' : chosen.extension);
  out.note(`rendering ${takeDir} with the ${chosen.name} profile`);
  let receipt: GuiRenderReceipt;
  if (opts.profile === 'still') {
    receipt = await stillGui(takeDir, video, request);
  } else if (opts.profile === 'master') {
    receipt = (await renderGuiMasterFile(takeDir, video, request)).receipt;
  } else {
    // Refuse a delivery this ffmpeg cannot make before the capture, not after it.
    requireEncoderFor(findProgram('ffmpeg'), opts.profile);
    const master = opts.master ?? temporarySibling(`${video}.master.mp4`);
    const { capture } = await renderGuiMasterFile(takeDir, master, request);
    try {
      receipt = await deliverGui(
        takeDir,
        capture,
        video,
        opts.profile,
        request,
        opts.master !== undefined,
      );
    } finally {
      if (opts.master === undefined) {
        for (const made of [master, `${master}.json`, compositePath(master)]) {
          rmSync(made, { force: true });
        }
      }
    }
  }
  if (receipt.size.advice) {
    out.warn(`${video}: ${receipt.size.advice}`);
  }
  for (const warning of [
    ...limitWarnings(receipt.capture, settings.limits),
    ...sizeWarnings(receipt.stream, settings.limits, opts.profile),
  ]) {
    out.warn(`${video}: ${warning}`);
  }
  const c = receipt.capture;
  const level = receipt.stream.level ? `, level ${receipt.stream.level}` : '';
  out.result(
    receipt,
    `${out.colors.success('rendered')} ${out.colors.path(video)} ${c.width}x${c.height}, ` +
      `${(c.frames / c.fps).toFixed(1)} s, ${c.screenshots} screenshots for ${c.frames} frames${level}`,
  );
}
