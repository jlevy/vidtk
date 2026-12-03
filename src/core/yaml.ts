/**
 * Every YAML document vidtk reads is parsed here, with one set of options, so a scenario,
 * a target map, a settings file, and a `--set` value follow the same rules, and a file left
 * mid-merge is named as such rather than as a puzzling syntax error.
 */

import { Lexer, parse } from 'yaml';
import { CliError } from './errors.js';

/**
 * YAML 1.2, a duplicate key refused (a later key silently winning hides a mistake), and
 * aliases bounded, so a small file cannot expand without limit.
 */
const OPTIONS = { version: '1.2', uniqueKeys: true, maxAliasCount: 100 } as const;

/** A line Git writes into a file whose merge it could not finish. */
const CONFLICT_MARKER = /^(<{7}|={7}|>{7})(?: |$)/m;

/**
 * Parse one YAML document; `where` names it in the error, which is a `CliError` that
 * keeps the parser's error as its cause.
 */
export function parseYaml(text: string, where: string): unknown {
  const marker = CONFLICT_MARKER.exec(text);
  if (marker) {
    const line = text.slice(0, marker.index).split('\n').length;
    throw new CliError(
      `${where}: line ${line} is a merge conflict marker (${marker[1] ?? ''}); finish the merge`,
    );
  }
  try {
    return parse(text, OPTIONS) as unknown;
  } catch (error) {
    throw new CliError(
      `${where}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`,
      undefined,
      { cause: error },
    );
  }
}

/** Whether YAML would read any of the value as a comment. */
export function yamlHasComment(text: string): boolean {
  return [...new Lexer().lex(text)].some((token) => token.startsWith('#'));
}
