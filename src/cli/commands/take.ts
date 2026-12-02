/**
 * `vidtk take`: run a scenario for real and write what it recorded with its receipt: a
 * terminal scenario's cast, or a GUI take's directory of frames and track.
 */

import { join } from 'node:path';
import type { Command } from 'commander';
import { take, TAKE_SETTINGS } from '../../backends/terminal/take.js';
import { loadAnyScenario } from '../../scenario/load.js';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { stopOnSignals } from '../../gui/lifecycle.js';
import { guiTake } from '../../gui/take.js';
import { GUI_TAKE_SETTINGS } from '../../scenario/gui.js';
import { engineOption, filmingBackend, guiPlan } from '../lib/gui.js';
import { context, stem } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  type SettingsFlags,
} from '../lib/settings.js';

interface TakeOptions extends SettingsFlags {
  output?: string;
  chrome?: string;
}

export function registerTake(program: Command): void {
  const command = program
    .command('take')
    .description('run a scenario for real and write what it recorded, with its receipt')
    .argument('<scenario>', 'scenario file: YAML, or Markdown with YAML front matter')
    .option(
      '-o, --output <path>',
      "the cast, or a GUI take's directory (default: out/<scenario>.cast or out/<scenario>.take)",
    )
    .option(
      '--chrome <path>',
      'Chrome executable (default: CHROME_PATH, then the usual install places)',
    );
  addSettingsOptions(command).action(
    async (scenarioFile: string, opts: TakeOptions, cmd: Command) => {
      const { options, out } = context(cmd);
      const overrides = flagOverrides(opts);
      // Refuse a bad scenario or setting before announcing the take.
      const loaded = loadAnyScenario(scenarioFile, process.env, overrides);
      if (loaded.backend !== 'terminal') {
        if (opts.dryRun) {
          guiPlan(out, loaded.backend, loaded.scenario, GUI_TAKE_SETTINGS);
          return;
        }
        const backend = filmingBackend(loaded.backend, loaded.scenario);
        const takeDir = opts.output ?? join('out', `${stem(scenarioFile)}.take`);
        // An interrupted take stops its browser and server before it exits.
        stopOnSignals((message) => {
          out.warn(message);
        });
        out.note(`taking ${scenarioFile} on ${backend.name} into ${takeDir}`);
        const receipt = await guiTake(loaded.scenario, {
          out: takeDir,
          backend,
          ...engineOption(backend.name, loaded.scenario, opts.chrome),
          log: (line) => {
            out.note(`  ${line}`);
          },
        });
        const lines = receipt.steps.map(
          (s) =>
            `  ${`${s.verb} ${s.argument}`.trim().slice(0, 32).padEnd(32)} ` +
            `${s.ok ? 'ok  ' : 'FAIL'} ${s.wait ?? ''}${s.ready_ms == null ? '' : ` ${s.ready_ms} ms`}`,
        );
        out.result(
          receipt,
          `${receipt.ok ? out.colors.success('took') : out.colors.error('take failed:')} ` +
            `${out.colors.path(takeDir)} (${receipt.duration_seconds.toFixed(1)} s, ` +
            `${receipt.frames.kept} frames)\n${[...lines, ...receipt.failures.map((f) => `  ${f}`)].join('\n')}`,
        );
        if (!receipt.ok) {
          process.exitCode = EXIT_CHECK_FAILED;
        }
        return;
      }
      const { scenario } = loaded;
      const cast = opts.output ?? join('out', `${stem(scenarioFile)}.cast`);
      if (opts.dryRun) {
        printSettings(
          out,
          scenario.sources.filter((s) => TAKE_SETTINGS.test(s.key)),
        );
        return;
      }
      out.note(`taking ${scenarioFile} (commands run for real; this takes as long as the take)`);
      const receipt = take(scenarioFile, cast, { quiet: options.quiet || options.json, overrides });
      const lines = receipt.steps.map(
        (s) =>
          `  ${s.label.padEnd(24)} ${s.wall_seconds.toFixed(3)} s  exit ${String(s.exit_code ?? s.signal)}`,
      );
      out.result(
        receipt,
        `${out.colors.success('took')} ${out.colors.path(cast)} (${receipt.duration_seconds.toFixed(1)} s)\n${lines.join('\n')}`,
      );
    },
  );
}
