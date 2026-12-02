/** Environment expansion for the paths and URLs a scenario names. */

import { CliError } from '../core/errors.js';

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
