/**
 * The environment a scenario's commands run with. Only an allowlist of the parent's
 * variables passes through, so a recorded command never sees a token, a credential, or
 * another tool's configuration that happens to be exported where vidtk runs, and a take
 * does not depend on what the person or CI job recording it had set. A scenario names any
 * further variable it needs in `pass_env`, or sets it in `env`.
 */

/** Variables a shell session needs to behave normally: identity, locale, time zone, terminal. */
export const PASSED_VARIABLES: readonly string[] = [
  'HOME',
  'USER',
  'LOGNAME',
  'SHELL',
  'PATH',
  'LANG',
  'LANGUAGE',
  'TZ',
  'TMPDIR',
  'TERM',
  'COLORTERM',
];

/** The locale categories, LC_ALL and LC_*, pass through with the rest of the locale. */
const passes = (name: string, extra: readonly string[]): boolean =>
  PASSED_VARIABLES.includes(name) || name.startsWith('LC_') || extra.includes(name);

/** The parent's variables a command may see: the allowlist plus `extra`. */
export function allowlistedEnv(
  parent: NodeJS.ProcessEnv,
  extra: readonly string[] = [],
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value !== undefined && passes(name, extra)) {
      env[name] = value;
    }
  }
  return env;
}
