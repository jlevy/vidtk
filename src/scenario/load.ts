/**
 * Load any scenario: read the envelope, then validate it against the schema its
 * `video.backend` picks. The commands that take every backend start here.
 */

import type { GuiBackendName } from '../backends/camera.js';
import type { Override } from '../core/settings.js';
import { checkScenarioFormat, documentBackend, readDocument } from './envelope.js';
import { type GuiScenario, GuiScenarioSchema, parseGuiScenario } from './gui.js';
import { type Scenario, ScenarioSchema, terminalScenario } from './terminal.js';

/**
 * Every top-level key a scenario file may hold, whatever its backend: the settings and
 * what each backend's take runs. A settings file may be any scenario.
 */
export const SCENARIO_KEYS: readonly string[] = [
  ...new Set([...Object.keys(ScenarioSchema.shape), ...Object.keys(GuiScenarioSchema.shape)]),
];

export type LoadedScenario =
  { backend: 'terminal'; scenario: Scenario } | { backend: GuiBackendName; scenario: GuiScenario };

export function loadAnyScenario(
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): LoadedScenario {
  const raw = readDocument(file);
  checkScenarioFormat(raw, file);
  const backend = documentBackend(raw, file, overrides);
  return backend === 'terminal'
    ? { backend, scenario: terminalScenario(raw, file, env, overrides) }
    : { backend, scenario: parseGuiScenario(raw, file, env, overrides) };
}
