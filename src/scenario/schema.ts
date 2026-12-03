/**
 * The scenario JSON Schema, generated from the zod models so it cannot drift from what
 * the loader accepts: a terminal scenario (src/scenario/terminal.ts) or a GUI scenario
 * (src/scenario/gui.ts). `vidtk schema` prints it; `schemas/scenario.schema.json` is the
 * committed copy an editor can point at, and `tests/schema.test.ts` keeps it current.
 *
 * It describes the file as written (zod's input side), so a field with a default is
 * optional. A few rules are code, not schema: a step's single action, the target map's
 * names, and environment variables, which the loader checks.
 */

import { z } from 'zod';
import { TargetMapSchema, GuiScenarioSchema } from './gui.js';
import { ScenarioSchema } from './terminal.js';

/** Where the committed schema is published, which is also its `$id`. */
export const SCENARIO_SCHEMA_ID =
  'https://raw.githubusercontent.com/jlevy/vidtk/main/schemas/scenario.schema.json';

/** The scenario JSON Schema, as a JSON-ready object. */
export function scenarioJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(z.union([ScenarioSchema, GuiScenarioSchema]), {
    io: 'input',
    target: 'draft-2020-12',
  });
  return {
    $schema: schema.$schema,
    $id: SCENARIO_SCHEMA_ID,
    title: 'vidtk scenario',
    description:
      'A vidtk scenario: the settings plus what a take runs. `video.backend` picks the ' +
      'steps: terminal (the default) runs commands; chrome and macos drive a page.',
    ...Object.fromEntries(Object.entries(schema).filter(([key]) => key !== '$schema')),
  };
}

/** The target map JSON Schema, for a target map kept in its own file. */
export function targetMapJsonSchema(): Record<string, unknown> {
  const schema = z.toJSONSchema(TargetMapSchema, { io: 'input', target: 'draft-2020-12' });
  return {
    $schema: schema.$schema,
    title: 'vidtk target map',
    description: 'Names a GUI scenario uses, as selectors and readiness waits.',
    ...Object.fromEntries(Object.entries(schema).filter(([key]) => key !== '$schema')),
  };
}

/** The schema as the committed file holds it: two-space JSON and a final newline. */
export function schemaText(schema: Record<string, unknown>): string {
  return `${JSON.stringify(schema, null, 2)}\n`;
}
