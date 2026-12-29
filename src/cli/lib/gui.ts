/** What the commands share for a GUI scenario: its plan, its backend, and its checks' report. */

import type { GuiBackend, GuiBackendName } from '../../backends/camera.js';
import { guiBackend } from '../../backends/registry.js';
import { checkScenario, summarize } from '../../core/check.js';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { type GuiScenario, resolveCamera } from '../../scenario/gui.js';
import type { GuiVerifyResult } from '../../verify/gui.js';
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
      `${backend} take, ${camera.name} camera: ${summary.steps} steps` +
        `${summary.warmup_steps ? ` (${summary.warmup_steps} warmup)` : ''}, at least ` +
        `${summary.min_seconds} s; ${summary.captions} captions` +
        `${summary.callouts > 0 ? `, ${summary.callouts} callouts` : ''}, ${summary.zooms} zooms; ` +
        `chapters: ${chapters}`,
      ...problems.map((problem) => `${out.colors.error('problem:')} ${problem}`),
    ],
  );
  if (problems.length > 0) {
    process.exitCode = EXIT_CHECK_FAILED;
  }
}

/**
 * The backend that films `name`, refusing a scenario that the file alone shows is wrong
 * and a backend this build cannot film; `--dry-run` still checks such a scenario.
 */
export function filmingBackend(name: GuiBackendName, scenario: GuiScenario): GuiBackend {
  const backend = guiBackend(name);
  if (backend === undefined) {
    throw new CliError(
      `this vidtk cannot film the ${name} backend yet; --dry-run checks the scenario`,
    );
  }
  const problems = checkScenario(scenario, name);
  if (problems.length > 0) {
    throw new CliError(
      `${scenario.file} has ${problems.length} problem(s); --dry-run lists them:\n` +
        problems.map((problem) => `  ${problem}`).join('\n'),
      EXIT_CHECK_FAILED,
    );
  }
  return backend;
}

/**
 * The engine a take runs: Chrome from `--chrome`, else the one the backend finds; or the
 * macOS host from `macos.host`, else vidtk's own, built on first use. On the macos backend
 * `--chrome` names only the Chrome that renders the video.
 */
export function engineOption(
  backend: GuiBackendName,
  scenario: GuiScenario,
  chrome: string | undefined,
): { executable?: string } {
  const executable = backend === 'chrome' ? chrome : (scenario.resolvedHost ?? undefined);
  return executable === undefined ? {} : { executable };
}

export function checkSummary(result: GuiVerifyResult): string {
  const applicable = result.checks.filter((check) => check.applicable !== false);
  const passed = applicable.filter((check) => check.ok).length;
  const skipped = result.checks.length - applicable.length;
  return `${passed} of ${applicable.length} checks passed${skipped === 0 ? '' : `, ${skipped} skipped`}`;
}

/** The checks' verdict as people read it: one line a check, its details under it. */
export function checkLines(out: Output, result: GuiVerifyResult): string[] {
  const lines = result.checks.flatMap((check) => [
    `${check.applicable === false ? 'skip' : check.ok ? out.colors.success('ok  ') : out.colors.error('FAIL')} ${check.name.padEnd(9)} ${check.summary}`,
    ...check.details.map((detail) => `       ${detail}`),
  ]);
  const timed = result.latencies.filter((each) => each.ready_ms != null);
  if (timed.length > 0) {
    lines.push(
      '',
      'latencies (input to first change, to ready):',
      ...timed.map(
        (each) =>
          `  step ${String(each.step).padStart(2)} ${each.action.padEnd(28)} ` +
          `${String(each.first_change_ms ?? '-').padStart(8)} ms ${String(each.ready_ms).padStart(8)} ms`,
      ),
    );
  }
  return lines;
}
