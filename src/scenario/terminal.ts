/**
 * Terminal scenarios: a terminal take's commands, validated on load. The envelope
 * (src/scenario/envelope.ts) reads the file, YAML or Markdown front matter.
 *
 * Paths in `path` resolve against the scenario file's directory; `cwd` and `path` expand
 * `$VAR` and `${VAR}` from the environment, and an unset variable is an error rather than
 * an empty string.
 */

import { dirname, isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import { CliError } from '../core/errors.js';
import {
  issueLines,
  type Override,
  type ResolvedSetting,
  SETTINGS_SHAPE,
  settingSources,
  videoSettings,
  withOverrides,
} from '../core/settings.js';
import {
  checkScenarioFormat,
  documentBackend,
  parseDocument,
  readDocument,
  SCENARIO_FORMATS,
} from './envelope.js';
import { expandVars } from './vars.js';

const Step = z
  .strictObject({
    label: z.string().optional(),
    run: z.string().optional(),
    comment: z.string().optional(),
    clear: z.boolean().default(false),
    before: z.array(z.string()).default([]),
    /** Seconds after the prompt returns; the scenario's `hold` when unset. */
    hold: z.number().nonnegative().optional(),
    stop_after: z.number().positive().optional(),
    during: z.array(z.strictObject({ at: z.number().nonnegative(), run: z.string() })).default([]),
  })
  .refine((step) => (step.run === undefined) !== (step.comment === undefined), {
    error: 'a step needs exactly one of `run` or `comment`',
  });

/** A scenario is the settings (src/core/settings.ts) plus what the take runs. */
export const ScenarioSchema = z.strictObject({
  /** Self-describing scenario format identifier (for example `vidtk/v1.0`). */
  format: z.enum(SCENARIO_FORMATS).optional(),
  ...SETTINGS_SHAPE,
  video: videoSettings(z.literal('terminal').default('terminal')).prefault({}),
  title: z.string().default(''),
  shell: z.string().default('/bin/bash'),
  cwd: z.string().default('.'),
  path: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  /** Names of further variables passed through from vidtk's own environment (src/core/env.ts). */
  pass_env: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'a variable name')).default([]),
  setup: z.array(z.string()).default([]),
  steps: z.array(Step).min(1),
});

export type Step = z.infer<typeof Step>;
export type Scenario = z.infer<typeof ScenarioSchema> & {
  /** Absolute path of the scenario file. */
  file: string;
  /** Resolved working directory and PATH prefix. */
  resolvedCwd: string;
  resolvedPath: string[];
  /** Each setting's value and whether a flag, the file, or the default set it. */
  sources: ResolvedSetting[];
};

/** Validate a terminal scenario's text: YAML, or Markdown by its extension. */
export function parseScenario(
  text: string,
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): Scenario {
  return terminalScenario(parseDocument(text, file), file, env, overrides);
}

/** Validate a terminal scenario's document, already read from YAML or front matter. */
export function terminalScenario(
  data: unknown,
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): Scenario {
  checkScenarioFormat(data, file);
  const backend = documentBackend(data, file, overrides);
  if (backend !== 'terminal') {
    throw new CliError(`${file}: a ${backend} scenario; this command takes terminal scenarios`);
  }
  const result = ScenarioSchema.safeParse(withOverrides(data, overrides));
  if (!result.success) {
    throw new CliError(`${file}: invalid scenario\n${issueLines(result.error)}`);
  }
  const dir = dirname(resolve(file));
  const resolveFrom = (p: string): string => {
    const expanded = expandVars(p, env);
    return isAbsolute(expanded) ? expanded : resolve(dir, expanded);
  };
  return {
    ...result.data,
    file: resolve(file),
    resolvedCwd: resolveFrom(result.data.cwd),
    resolvedPath: result.data.path.map(resolveFrom),
    sources: settingSources(result.data, data, overrides),
  };
}

export function loadScenario(
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): Scenario {
  return terminalScenario(readDocument(file), file, env, overrides);
}

/** A step's hold: its own, or the scenario's. */
export function stepHold(scenario: Scenario, step: Step): number {
  return step.hold ?? scenario.hold;
}

/** The label a step is known by in markers, chapters, and receipts. */
export function stepLabel(step: Step, index: number): string {
  return step.label ?? step.run?.split(/\s+/).slice(0, 3).join(' ') ?? `step ${index + 1}`;
}
