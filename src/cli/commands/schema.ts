/** `vidtk schema`: print the scenario JSON Schema, or the target map's. */

import type { Command } from 'commander';
import { scenarioJsonSchema, schemaText, targetMapJsonSchema } from '../../scenario/schema.js';

export function registerSchema(program: Command): void {
  program
    .command('schema')
    .description('print the scenario JSON Schema (schemas/scenario.schema.json)')
    .option('--targets', "print the GUI target map's schema instead")
    .action((opts: { targets?: boolean }) => {
      process.stdout.write(schemaText(opts.targets ? targetMapJsonSchema() : scenarioJsonSchema()));
    });
}
