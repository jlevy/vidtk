/**
 * Load any scenario: read the envelope, then validate it against the schema its
 * `video.backend` picks. The commands that take every backend start here.
 */

import type { GuiBackendName } from '../backends/camera.js';
import type { Override } from '../core/settings.js';
import { documentBackend, readDocument } from './envelope.js';
import { type GuiScenario, parseGuiScenario } from './gui.js';
import { type Scenario, terminalScenario } from './terminal.js';

export type LoadedScenario =
  { backend: 'terminal'; scenario: Scenario } | { backend: GuiBackendName; scenario: GuiScenario };

export function loadAnyScenario(
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): LoadedScenario {
  const raw = readDocument(file);
  const backend = documentBackend(raw, file, overrides);
  return backend === 'terminal'
    ? { backend, scenario: terminalScenario(raw, file, env, overrides) }
    : { backend, scenario: parseGuiScenario(raw, file, env, overrides) };
}
