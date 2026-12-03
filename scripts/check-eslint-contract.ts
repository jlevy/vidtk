/**
 * The lint floor's contract: `node dist/scripts/check-eslint-contract.js`.
 *
 * It asserts the effective configuration, not the config file's text: for a TypeScript
 * and a JavaScript file in the repository, each floor rule must resolve to error with its
 * options, and the probes in scripts/lint-probe/ must draw a report from each one. That
 * catches an entry added later that switches a rule off, a preset that stopped applying,
 * and a glob that stopped matching. `tbd guidelines typescript-lint-format-rules` and
 * `ci-and-gates-rules` (Keep a Known Violation) carry the rule.
 */

import { join } from 'node:path';
import { ESLint, type Linter } from 'eslint';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { fail } from './lib/process.js';

/** A rule that must be at error, with the options it must carry, if any. */
type Contract = Record<string, unknown[]>;

export const TS_CONTRACT: Contract = {
  curly: ['all'],
  'no-control-regex': [],
  'no-restricted-syntax': [],
  '@typescript-eslint/no-floating-promises': [],
  '@typescript-eslint/no-restricted-imports': [],
  '@typescript-eslint/switch-exhaustiveness-check': [],
  // In the strict preset and configured nowhere here: it proves the preset still applies.
  '@typescript-eslint/use-unknown-in-catch-callback-variable': [],
};

export const JS_CONTRACT: Contract = {
  curly: ['all'],
  'no-control-regex': [],
  'no-restricted-imports': [],
  'no-unused-vars': [],
};

/** The rules each probe must draw a report from. */
export const PROBE_TS = [
  'curly',
  'no-control-regex',
  'no-restricted-syntax',
  '@typescript-eslint/no-floating-promises',
  '@typescript-eslint/no-restricted-imports',
  '@typescript-eslint/switch-exhaustiveness-check',
];
export const PROBE_JS = ['curly', 'no-restricted-imports', 'no-unused-vars'];

/** Where a resolved rule set breaks a contract. */
export function contractProblems(
  file: string,
  rules: Partial<Linter.RulesRecord>,
  contract: Contract,
): string[] {
  const problems: string[] = [];
  for (const [rule, options] of Object.entries(contract)) {
    const entry = rules[rule];
    const [severity, ...actual] = Array.isArray(entry) ? entry : [entry];
    if (severity !== 2 && severity !== 'error') {
      problems.push(`${file}: ${rule} is ${JSON.stringify(severity ?? 'off')}, not error`);
    } else if (options.some((option, i) => JSON.stringify(actual[i]) !== JSON.stringify(option))) {
      problems.push(
        `${file}: ${rule} has options ${JSON.stringify(actual)}, not ${JSON.stringify(options)}`,
      );
    }
  }
  return problems;
}

/** The required rules a probe's lint results did not report. */
export function missingReports(file: string, reported: string[], required: string[]): string[] {
  return required
    .filter((rule) => !reported.includes(rule))
    .map((rule) => `${file}: the probe drew no ${rule} report`);
}

async function probeReports(probe: string): Promise<string[]> {
  // The probes are ignored by the ordinary run, so they are linted with ignores off.
  const [result] = await new ESLint({ cwd: PACKAGE_ROOT, ignore: false }).lintFiles([
    join(PACKAGE_ROOT, probe),
  ]);
  const fatal = result?.messages.find((message) => message.fatal === true);
  if (fatal !== undefined) {
    throw new Error(`${probe}: ${fatal.message}`);
  }
  return (result?.messages ?? []).flatMap((message) => (message.ruleId ? [message.ruleId] : []));
}

async function main(): Promise<number> {
  const eslint = new ESLint({ cwd: PACKAGE_ROOT });
  const config = async (file: string): Promise<Partial<Linter.RulesRecord>> =>
    ((await eslint.calculateConfigForFile(join(PACKAGE_ROOT, file))) as Linter.Config).rules ?? {};
  const problems = [
    ...contractProblems('src/cli/main.ts', await config('src/cli/main.ts'), TS_CONTRACT),
    ...contractProblems('eslint.config.js', await config('eslint.config.js'), JS_CONTRACT),
    ...missingReports(
      'scripts/lint-probe/probe.ts',
      await probeReports('scripts/lint-probe/probe.ts'),
      PROBE_TS,
    ),
    ...missingReports(
      'scripts/lint-probe/probe.mjs',
      await probeReports('scripts/lint-probe/probe.mjs'),
      PROBE_JS,
    ),
  ];
  for (const problem of problems) {
    process.stderr.write(`${problem}\n`);
  }
  process.stdout.write(
    `lint contract: ${Object.keys(TS_CONTRACT).length + Object.keys(JS_CONTRACT).length} rules, ` +
      `${PROBE_TS.length + PROBE_JS.length} probe reports, ${problems.length} problems\n`,
  );
  return problems.length === 0 ? 0 : 1;
}

if (process.argv[1]?.endsWith('check-eslint-contract.js')) {
  main().then(
    (code) => (process.exitCode = code),
    (error: unknown) => {
      fail('check-eslint-contract', error);
      process.exitCode = 2;
    },
  );
}
