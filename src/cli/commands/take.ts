/** `vidtk take`: run a scenario for real and write its cast and receipt. */

import { join } from 'node:path';
import type { Command } from 'commander';
import { take, TAKE_SETTINGS } from '../../backends/terminal/take.js';
import { loadAnyScenario } from '../../scenario/load.js';
import { GUI_TAKE_SETTINGS } from '../../scenario/gui.js';
import { guiPlan, guiTakeUnavailable } from '../lib/gui.js';
import { context, stem } from '../lib/context.js';
import {
  addSettingsOptions,
  flagOverrides,
  printSettings,
  type SettingsFlags,
} from '../lib/settings.js';

interface TakeOptions extends SettingsFlags {
  output?: string;
}

export function registerTake(program: Command): void {
  const command = program
    .command('take')
    .description('run a scenario for real and write its cast and receipt')
    .argument('<scenario>', 'scenario file: YAML, or Markdown with YAML front matter')
    .option('-o, --output <cast>', 'cast to write (default: out/<scenario>.cast)');
  addSettingsOptions(command).action((scenarioFile: string, opts: TakeOptions, cmd: Command) => {
    const { options, out } = context(cmd);
    const cast = opts.output ?? join('out', `${stem(scenarioFile)}.cast`);
    const overrides = flagOverrides(opts);
    // Refuse a bad scenario or setting before announcing the take.
    const loaded = loadAnyScenario(scenarioFile, process.env, overrides);
    if (loaded.backend !== 'terminal') {
      if (opts.dryRun) {
        guiPlan(out, loaded.backend, loaded.scenario, GUI_TAKE_SETTINGS);
        return;
      }
      guiTakeUnavailable(loaded.backend);
    }
    const { scenario } = loaded;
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
  });
}
