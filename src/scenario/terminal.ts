/**
 * Scenario files: YAML describing a terminal take, validated on load.
 *
 * Paths in `path` resolve against the scenario file's directory; `cwd` and `path` expand
 * `$VAR` and `${VAR}` from the environment, and an unset variable is an error rather than
 * an empty string.
 */

import { readFileSync } from 'node:fs';
import { dirname, isAbsolute, resolve } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { z } from 'zod';
import { CliError } from '../core/errors.js';
import {
  issueLines,
  type Override,
  type ResolvedSetting,
  SETTINGS_SHAPE,
  settingSources,
  withOverrides,
} from '../core/settings.js';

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
const ScenarioSchema = z.strictObject({
  ...SETTINGS_SHAPE,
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

/** Every top-level key a scenario file may hold: its settings and what the take runs. */
export const SCENARIO_KEYS: readonly string[] = Object.keys(ScenarioSchema.shape);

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

/** Expand `$VAR` and `${VAR}`; an unset variable is an error, not an empty string. */
export function expandVars(value: string, env: NodeJS.ProcessEnv = process.env): string {
  return value.replace(
    /\$(?:\{(\w+)\}|(\w+))/g,
    (_, braced: string | undefined, bare: string | undefined) => {
      const name = (braced ?? bare)!;
      const found = env[name];
      if (found === undefined) {
        throw new CliError(`environment variable ${name} is not set (used in "${value}")`);
      }
      return found;
    },
  );
}

export function parseScenario(
  text: string,
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): Scenario {
  let data: unknown;
  try {
    data = parseYaml(text);
  } catch (error) {
    throw new CliError(`${file}: not valid YAML: ${(error as Error).message}`);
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
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    throw new CliError(`cannot read scenario ${file}`);
  }
  return parseScenario(text, file, env, overrides);
}

/** A step's hold: its own, or the scenario's. */
export function stepHold(scenario: Scenario, step: Step): number {
  return step.hold ?? scenario.hold;
}

/** The label a step is known by in markers, chapters, and receipts. */
export function stepLabel(step: Step, index: number): string {
  return step.label ?? step.run?.split(/\s+/).slice(0, 3).join(' ') ?? `step ${index + 1}`;
}
