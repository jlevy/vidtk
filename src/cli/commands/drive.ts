/** `vidtk __drive`: the in-PTY half of `take`; hidden, not for direct use. */

import type { Command } from 'commander';
import { drive } from '../../backends/terminal/driver.js';
import type { Override } from '../../core/settings.js';

export function registerDrive(program: Command): void {
  program
    .command('__drive', { hidden: true })
    .argument('<scenario>')
    .requiredOption('--sidecar <path>')
    .option('--overrides <json>', 'the `--set` overrides of the take, as JSON', '[]')
    .action(async (scenario: string, opts: { sidecar: string; overrides: string }) => {
      await drive(scenario, opts.sidecar, JSON.parse(opts.overrides) as Override[]);
    });
}
