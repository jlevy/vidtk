/**
 * What can be wrong with a GUI scenario, and what it will do, found from its file alone:
 * the checks behind `vidtk make --dry-run`, which start no browser and no host. From
 * Metabrowser's gui-demo (`core/check.mjs`).
 */

import { statSync } from 'node:fs';
import { dirname, extname, isAbsolute, resolve } from 'node:path';
import type { GuiBackendName } from '../backends/camera.js';
import {
  type GuiScenario,
  type GuiStep,
  guiStepHold,
  parseReference,
  resolveWarmup,
  stepsFor,
} from '../scenario/gui.js';
import { keyForCharacter, keyForName } from './keys.js';
import { averageInterval, DEFAULT_PROFILE } from './typing.js';

/**
 * The highest `$N` a target or wait uses, which the reference must supply. The page
 * helper fills `$1`, `$2`, ... into every string of a target or wait, so every string
 * here counts.
 */
export function needed(spec: unknown): number {
  const uses = [...JSON.stringify(spec ?? null).matchAll(/\$(\d+)/g)].map((m) => Number(m[1]));
  return Math.max(0, ...uses);
}

/** The target and wait references a step makes, by field, and the table each names. */
function references(step: GuiStep): [string, string, 'targets' | 'waits'][] {
  const found: [string, string, 'targets' | 'waits'][] = [];
  if (step.click !== undefined) {
    found.push(['click', step.click, 'targets']);
  }
  if (step.hover !== undefined) {
    found.push(['hover', step.hover, 'targets']);
  }
  if (step.scroll !== undefined) {
    found.push(['scroll.over', step.scroll.over, 'targets']);
  }
  if (typeof step.zoom === 'object') {
    found.push(['zoom.to', step.zoom.to, 'targets']);
  }
  if (step.wait !== undefined) {
    found.push(['wait', step.wait, 'waits']);
  }
  return found;
}

/** Image formats accepted for staged callout logos and framed title-bar marks. */
export const STAGE_IMAGE_EXTENSIONS: ReadonlySet<string> = new Set([
  '.png',
  '.svg',
  '.webp',
  '.jpg',
  '.jpeg',
]);

/**
 * Resolve and validate an image path referenced by `stage.title_bar_mark` or `callout.image`.
 * Returns the resolved file path, or a descriptive problem message when invalid or missing.
 */
export function resolveStageImage(
  rawPath: string,
  baseDir: string,
  where: string,
): { ok: true; path: string; ext: string } | { ok: false; problem: string } {
  const ext = extname(rawPath).toLowerCase();
  if (!STAGE_IMAGE_EXTENSIONS.has(ext)) {
    return {
      ok: false,
      problem: `${where}: unsupported image extension "${ext || '(none)'}" (use .png, .svg, .webp, or .jpg)`,
    };
  }
  const full = isAbsolute(rawPath) ? rawPath : resolve(baseDir, rawPath);
  const stat = statSync(full, { throwIfNoEntry: false });
  if (stat === undefined) {
    return { ok: false, problem: `${where}: image file not found: ${rawPath}` };
  }
  if (!stat.isFile()) {
    return { ok: false, problem: `${where}: image path is not a regular file: ${rawPath}` };
  }
  return { ok: true, path: full, ext };
}

function checkStageImage(rawPath: string, scenarioFile: string, where: string): string | null {
  const checked = resolveStageImage(rawPath, dirname(scenarioFile), where);
  return checked.ok ? null : checked.problem;
}

/**
 * Everything about a loaded scenario that can be wrong before anything is filmed, beyond
 * what the schema and the loader already reject: the argument counts of references, keys
 * and typed characters the driver cannot press, empty text, a zoom out with no zoom in or
 * a zoom in while zoomed, and no step for the backend at all. A step is numbered as the
 * file has it, counting from 1. Returns the problems, empty when the scenario is sound.
 */
export function checkScenario(scenario: GuiScenario, backend: GuiBackendName): string[] {
  const problems: string[] = [];
  if (scenario.stage.title_bar_mark !== null) {
    const issue = checkStageImage(
      scenario.stage.title_bar_mark,
      scenario.file,
      `${scenario.file} stage.title_bar_mark`,
    );
    if (issue !== null) {
      problems.push(issue);
    }
  }
  if (stepsFor(scenario, backend).length === 0) {
    problems.push(`${scenario.file}: no step runs on ${backend}; each is \`only\` another backend`);
  }
  let zoomed = false;
  let calloutOpen = false;
  scenario.steps.forEach((step, index) => {
    if (step.only !== undefined && step.only !== backend) {
      return;
    }
    const where = `${scenario.file} step ${index + 1}`;
    for (const [field, reference, table] of references(step)) {
      const { name, args } = parseReference(reference);
      const specs = scenario.map[table];
      const want = needed(Object.hasOwn(specs, name) ? specs[name] : undefined);
      if (args.length < want) {
        problems.push(`${where} ${field}: ${name} needs ${want} argument(s), got ${args.length}`);
      }
    }
    if (step.key !== undefined) {
      try {
        keyForName(typeof step.key === 'string' ? step.key : step.key.hold);
      } catch (error) {
        problems.push(`${where} key: ${(error as Error).message}`);
      }
    }
    for (const character of step.type ?? '') {
      try {
        keyForCharacter(character);
      } catch (error) {
        problems.push(`${where} type: ${(error as Error).message}`);
      }
    }
    for (const field of ['caption', 'chapter'] as const) {
      if (step[field]?.trim() === '') {
        problems.push(`${where} ${field}: is empty`);
      }
    }
    if (step.callout === 'out') {
      if (!calloutOpen) {
        problems.push(`${where} callout: out with no earlier callout`);
      }
      calloutOpen = false;
    } else if (typeof step.callout === 'string') {
      if (step.callout.trim() === '') {
        problems.push(`${where} callout: is empty`);
      }
      calloutOpen = true;
    } else if (typeof step.callout === 'object') {
      for (const field of ['eyebrow', 'wordmark', 'title', 'body'] as const) {
        if (step.callout[field]?.trim() === '') {
          problems.push(`${where} callout.${field}: is empty`);
        }
      }
      if (step.callout.image !== undefined) {
        const issue = checkStageImage(step.callout.image, scenario.file, `${where} callout.image`);
        if (issue !== null) {
          problems.push(issue);
        }
      }
      calloutOpen = true;
    }
    if (step.zoom === 'out' && !zoomed) {
      problems.push(`${where} zoom: out with no earlier zoom in`);
    }
    // The stage eases a zoom out and then cuts to the next: zoom out between two.
    if (typeof step.zoom === 'object' && zoomed) {
      problems.push(`${where} zoom: in while zoomed in; zoom out first`);
    }
    if (step.zoom !== undefined) {
      zoomed = step.zoom !== 'out';
    }
  });
  const explicitWarmup = Array.isArray(scenario.warmup)
    ? scenario.warmup
    : typeof scenario.warmup === 'object' && Array.isArray(scenario.warmup.steps)
      ? scenario.warmup.steps
      : [];
  explicitWarmup.forEach((step, index) => {
    if (step.only !== undefined && step.only !== backend) {
      return;
    }
    const where = `${scenario.file} warmup step ${index + 1}`;
    for (const [field, reference, table] of references(step)) {
      const { name, args } = parseReference(reference);
      const specs = scenario.map[table];
      const want = needed(Object.hasOwn(specs, name) ? specs[name] : undefined);
      if (args.length < want) {
        problems.push(`${where} ${field}: ${name} needs ${want} argument(s), got ${args.length}`);
      }
    }
    if (step.key !== undefined) {
      try {
        keyForName(typeof step.key === 'string' ? step.key : step.key.hold);
      } catch (error) {
        problems.push(`${where} key: ${(error as Error).message}`);
      }
    }
    for (const character of step.type ?? '') {
      try {
        keyForCharacter(character);
      } catch (error) {
        problems.push(`${where} type: ${(error as Error).message}`);
      }
    }
  });
  return problems;
}

export interface Summary {
  steps: number;
  warmup_steps?: number;
  chapters: string[];
  captions: number;
  callouts: number;
  zooms: number;
  /** Seconds: a floor, since waits and the camera's own pace add to it. */
  min_seconds: number;
}

/**
 * What a scenario will do, from the file alone: its steps, chapters, captions, and zooms,
 * and a lower bound on its length: the lead-in, holds, typing at the profile's mean pace,
 * and tail.
 */
export function summarize(scenario: GuiScenario, backend: GuiBackendName): Summary {
  const steps = stepsFor(scenario, backend);
  const warmupSteps = resolveWarmup(scenario, backend)?.steps.length ?? 0;
  const pace = averageInterval({ ...DEFAULT_PROFILE, wpm: scenario.typing.wpm });
  let seconds = scenario.lead_in + scenario.tail;
  for (const step of steps) {
    const held = typeof step.key === 'object' ? step.key.seconds : 0;
    const scrolled = step.scroll?.duration ?? 0;
    seconds += guiStepHold(scenario, step) + held + scrolled + (step.type?.length ?? 0) * pace;
  }
  return {
    steps: steps.length,
    ...(warmupSteps > 0 ? { warmup_steps: warmupSteps } : {}),
    chapters: steps.flatMap((step) => (step.chapter === undefined ? [] : [step.chapter])),
    captions: steps.filter((step) => step.caption !== undefined).length,
    callouts: steps.filter((step) => step.callout !== undefined && step.callout !== 'out').length,
    zooms: steps.filter((step) => typeof step.zoom === 'object').length,
    min_seconds: Math.round(seconds * 10) / 10,
  };
}
