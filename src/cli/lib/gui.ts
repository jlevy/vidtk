/** What `take` and `make` print for a GUI scenario before anything is filmed. */

import type { GuiBackendName } from '../../backends/camera.js';
import { checkScenario, summarize } from '../../core/check.js';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { type GuiScenario, resolveCamera } from '../../scenario/gui.js';
import type { Output } from './output.js';
import { printSettings } from './settings.js';

/**
 * A GUI scenario's plan: its settings (those `filter` matches, or all), the camera that
 * films it, what it will do, and every problem the file alone shows. A problem fails the
 * command, as a check does.
 */
export function guiPlan(
  out: Output,
  backend: GuiBackendName,
  scenario: GuiScenario,
  filter: RegExp | null,
  extra: Record<string, unknown> = {},
): void {
  const camera = resolveCamera(backend, scenario.video.camera);
  const summary = summarize(scenario, backend);
  const problems = checkScenario(scenario, backend);
  const chapters = summary.chapters.length === 0 ? 'none' : summary.chapters.join(', ');
  printSettings(
    out,
    filter === null ? scenario.sources : scenario.sources.filter((s) => filter.test(s.key)),
    { ...extra, backend, camera: camera.name, summary, problems },
    [
      '',
      `${backend} take, ${camera.name} camera: ${summary.steps} steps, at least ` +
        `${summary.min_seconds} s; ${summary.captions} captions, ${summary.zooms} zooms; ` +
        `chapters: ${chapters}`,
      ...problems.map((problem) => `${out.colors.error('problem:')} ${problem}`),
    ],
  );
  if (problems.length > 0) {
    process.exitCode = EXIT_CHECK_FAILED;
  }
}

/** Refuse a GUI take this build cannot film yet; `--dry-run` still checks the scenario. */
export function guiTakeUnavailable(backend: GuiBackendName): never {
  throw new CliError(
    `this vidtk cannot film the ${backend} backend yet; --dry-run checks the scenario`,
  );
}
