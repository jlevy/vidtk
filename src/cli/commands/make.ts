/**
 * `vidtk make`: take, render, verify, and deliver in one step. A terminal scenario is
 * verified before anything is delivered; a GUI scenario's checks read its web MP4, so its
 * deliveries are made first and the verdict decides the exit status.
 */

import { dirname, join } from 'node:path';
import type { Command } from 'commander';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { type DeliveryName, PROFILES } from '../../core/profiles.js';
import { sourceState } from '../../core/provenance.js';
import { take } from '../../backends/terminal/take.js';
import { loadAnyScenario } from '../../scenario/load.js';
import { capture, deliver, writeRenderReceipt } from '../../render/capture.js';
import { limitWarnings, sizeWarnings } from '../../verify/limits.js';
import { verify } from '../../verify/verify.js';
import { findProgram, requireEncoderFor } from '../../core/tools.js';
import { context, ensureFonts, stem } from '../lib/context.js';
import type { GuiBackendName } from '../../backends/camera.js';
import { stopOnSignals } from '../../gui/lifecycle.js';
import { guiTake } from '../../gui/take.js';
import { deliverGui, renderGuiMasterFile, stillGui } from '../../render/gui.js';
import type { GuiScenario } from '../../scenario/gui.js';
import { verifyGuiTake } from '../../verify/gui.js';
import { checkLines, engineOption, filmingBackend, guiPlan } from '../lib/gui.js';
import type { Output } from '../lib/output.js';
import { guiRequest } from './render.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  type SettingsFlags,
} from '../lib/settings.js';

interface MakeOptions extends SettingsFlags {
  out: string;
  gif?: boolean;
  webp?: boolean;
  webm?: boolean;
  still?: boolean;
  chrome?: string;
}

export function registerMake(program: Command): void {
  const command = program
    .command('make')
    .description('take, render, verify, and deliver in one step')
    .argument('<scenario>', 'scenario file: YAML, or Markdown with YAML front matter')
    .option('--out <dir>', 'output directory', 'out')
    .option('--gif', 'also deliver an animated GIF')
    .option('--webp', 'also deliver an animated WebP')
    .option('--webm', 'also deliver AV1 in WebM')
    .option('--still', 'also deliver a still PNG (the last frame by default)')
    .option(
      '--chrome <path>',
      'Chrome executable (default: CHROME_PATH, then the usual install places)',
    );
  addSettingsOptions(command, { capture: true, budget: true }).action(
    async (scenarioFile: string, opts: MakeOptions, cmd: Command) => {
      const { options, out } = context(cmd);
      const overrides = flagOverrides(opts);
      // Refuse a bad scenario or setting before any work.
      const loaded = loadAnyScenario(scenarioFile, process.env, overrides);
      // The `deliveries` setting (a channel's, the file's, or the default), then the flags'.
      const flagged: DeliveryName[] = [
        ...(opts.gif ? (['gif'] as const) : []),
        ...(opts.webp ? (['webp'] as const) : []),
        ...(opts.webm ? (['webm'] as const) : []),
        ...(opts.still ? (['still'] as const) : []),
      ];
      const profiles = [...new Set([...loaded.scenario.deliveries, ...flagged])];
      const name = stem(scenarioFile);
      const deliveries = profiles.map((p) => join(opts.out, `${name}${PROFILES[p].extension}`));
      if (loaded.backend !== 'terminal' && opts.dryRun) {
        guiPlan(out, loaded.backend, loaded.scenario, null, { deliveries });
        return;
      }
      if (!opts.dryRun) {
        // Refuse a delivery this ffmpeg cannot make before the take, not after it.
        const ffmpeg = findProgram('ffmpeg');
        for (const profileName of profiles) {
          requireEncoderFor(ffmpeg, profileName);
        }
      }
      if (loaded.backend !== 'terminal') {
        await makeGui(out, loaded.backend, loaded.scenario, name, profiles, opts);
        return;
      }
      const { scenario } = loaded;
      if (opts.dryRun) {
        printSettings(out, scenario.sources, { deliveries });
        return;
      }
      const cast = join(opts.out, `${name}.cast`);
      const master = join(opts.out, `${name}.master.mp4`);
      // The tree as it was before anything ran: every receipt this make writes records it.
      const source = sourceState(dirname(scenario.file));
      await ensureFonts(out, scenario.terminal.font_family);
      out.note(`taking ${scenarioFile} (commands run for real)`);
      const recorded = take(scenarioFile, cast, {
        quiet: options.quiet || options.json,
        overrides,
        source,
      });
      out.note(`capturing ${master}`);
      const captured = await capture(cast, master, {
        settings: scenario,
        ...(opts.chrome === undefined ? {} : { chromePath: opts.chrome }),
        onProgress: (done, total) => {
          out.note(`  frame ${done} / ${total}`);
        },
      });
      const verified = verify(cast, master, scenario.video.fps);
      if (!verified.ok) {
        out.result(
          { take: recorded, capture: captured, verify: verified, deliveries: [] },
          `${out.colors.error('timing mismatch')} in ${out.colors.path(master)}; nothing delivered\n` +
            `  missing ${JSON.stringify(verified.missing)} unexpected ${JSON.stringify(verified.unexpected)}`,
        );
        process.exitCode = EXIT_CHECK_FAILED;
        return;
      }
      const limits = limitWarnings(captured, scenario.limits);
      for (const warning of limits) {
        out.warn(`${master}: ${warning}`);
      }
      const delivered = [];
      for (const profileName of profiles) {
        const video = join(opts.out, `${name}${PROFILES[profileName].extension}`);
        out.note(`delivering ${video}`);
        const receipt = writeRenderReceipt(
          cast,
          video,
          profileName,
          captured,
          await deliver(captured, video, profileName, scenario.video),
          true,
          source,
          scenario.sources,
        );
        if (receipt.size.advice) {
          out.warn(`${video}: ${receipt.size.advice}`);
        }
        const sized = sizeWarnings(receipt.stream, scenario.limits, profileName);
        for (const warning of sized) {
          out.warn(`${video}: ${warning}`);
        }
        delivered.push({ video, size: receipt.size, limits: sized });
      }
      out.result(
        { take: recorded, capture: captured, verify: verified, limits, deliveries: delivered },
        `${out.colors.success('made')} ${delivered.map((d) => out.colors.path(d.video)).join(', ')}\n` +
          recorded.steps
            .map((s) => `  ${s.label.padEnd(24)} ${s.wall_seconds.toFixed(3)} s`)
            .join('\n'),
      );
    },
  );
}

/**
 * A GUI make: the take, its master, each delivery, then every check, over the take, the
 * master, the web MP4, and the still if one was made. A failed take stops before the
 * render; a failed check leaves the deliveries beside the verdict and exits 1.
 */
async function makeGui(
  out: Output,
  backendName: GuiBackendName,
  scenario: GuiScenario,
  name: string,
  profiles: readonly DeliveryName[],
  opts: MakeOptions,
): Promise<void> {
  const backend = filmingBackend(backendName, scenario);
  stopOnSignals((message) => {
    out.warn(message);
  });
  const takeDir = join(opts.out, `${name}.take`);
  const master = join(opts.out, `${name}.master.mp4`);
  out.note(`taking ${scenario.file} on ${backend.name} into ${takeDir}`);
  const taken = await guiTake(scenario, {
    out: takeDir,
    backend,
    ...engineOption(backend.name, scenario, opts.chrome),
    log: (line) => {
      out.note(`  ${line}`);
    },
  });
  if (!taken.ok) {
    out.result(
      { take: taken, deliveries: [] },
      `${out.colors.error('take failed:')} ${out.colors.path(takeDir)}; nothing rendered\n` +
        taken.failures.map((failure) => `  ${failure}`).join('\n'),
    );
    process.exitCode = EXIT_CHECK_FAILED;
    return;
  }
  const request = guiRequest(out, scenario, scenario.sources, opts.chrome);
  out.note(`rendering ${master}`);
  const { capture: captured } = await renderGuiMasterFile(takeDir, master, request);
  const limits = limitWarnings(captured, scenario.limits);
  for (const warning of limits) {
    out.warn(`${master}: ${warning}`);
  }
  const delivered = [];
  let still: string | undefined;
  for (const profileName of profiles) {
    const video = join(opts.out, `${name}${PROFILES[profileName].extension}`);
    out.note(`delivering ${video}`);
    const receipt =
      profileName === 'still'
        ? await stillGui(takeDir, video, request)
        : await deliverGui(takeDir, captured, video, profileName, request, true);
    if (profileName === 'still') {
      still = video;
    }
    if (receipt.size.advice) {
      out.warn(`${video}: ${receipt.size.advice}`);
    }
    const sized = sizeWarnings(receipt.stream, scenario.limits, profileName);
    for (const warning of sized) {
      out.warn(`${video}: ${warning}`);
    }
    delivered.push({ video, size: receipt.size, limits: sized });
  }
  out.note('verifying');
  const verified = verifyGuiTake(takeDir, {
    master,
    web: profiles.includes('web') ? join(opts.out, `${name}${PROFILES.web.extension}`) : null,
    settings: scenario,
    ...(still === undefined ? {} : { still }),
  });
  const passed = verified.checks.filter((check) => check.ok).length;
  out.result(
    { take: taken, capture: captured, verify: verified, limits, deliveries: delivered },
    [
      `${verified.ok ? out.colors.success('made') : out.colors.error('made, but checks failed:')} ` +
        delivered.map((d) => out.colors.path(d.video)).join(', '),
      `${passed} of ${verified.checks.length} checks passed`,
      ...checkLines(out, verified),
    ].join('\n'),
  );
  if (!verified.ok) {
    process.exitCode = EXIT_CHECK_FAILED;
  }
}
