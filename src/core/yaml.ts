/**
 * Every YAML vidtk reads, parsed in one place (`tbd guidelines
 * typescript-yaml-handling-rules`). A file a person edits is refused by line when it holds
 * an unresolved Git merge conflict, before the parser would report the markers as a
 * puzzling syntax error, and a value that is not YAML is input to fix (exit 2), never an
 * unexpected error. vidtk writes no YAML, so there are no stringify options to share.
 * ESLint refuses the `yaml` package's parsers everywhere else in src/.
 */

import { parse } from 'yaml';
import { CliError, EXIT_USAGE } from './errors.js';

/** A conflict marker Git writes: seven of one character at the start of a line. */
const CONFLICT_MARKER = /^(<{7}|={7}|>{7})(?: |$)/m;

/** The YAML in a file the user wrote (`file` names it in errors). */
export function parseYamlFile(text: string, file: string): unknown {
  const marker = CONFLICT_MARKER.exec(text);
  if (marker !== null) {
    const line = text.slice(0, marker.index).split('\n').length;
    throw new CliError(
      `${file}:${String(line)}: an unresolved merge conflict (${marker[1]!}); resolve it and run again`,
    );
  }
  return parseYamlValue(text, file);
}

/** One YAML value, such as `--set`'s; `what` names it in the error. */
export function parseYamlValue(text: string, what: string): unknown {
  try {
    return parse(text) as unknown;
  } catch (error) {
    throw new CliError(`${what}: not valid YAML: ${(error as Error).message}`, EXIT_USAGE, {
      cause: error,
    });
  }
}
