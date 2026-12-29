/**
 * The scenario envelope: a YAML file, or a Markdown file whose YAML front matter is the
 * scenario and whose body documents it. Either way the top-level keys are the settings
 * (src/core/settings.ts) plus the scenario's own fields, and `video.backend` says which
 * step schema the rest follows: `terminal` (src/scenario/terminal.ts), or `chrome` and
 * `macos` (src/scenario/gui.ts).
 */

import { readFileSync } from 'node:fs';
import { extname } from 'node:path';
import { CliError } from '../core/errors.js';
import {
  type Backend,
  BACKENDS,
  DEFAULTS,
  type Override,
  withOverrides,
} from '../core/settings.js';
import { parseYaml } from '../core/yaml.js';

/** The extensions read as Markdown, whose front matter is the document. */
const MARKDOWN = new Set(['.md', '.markdown']);

/** Supported scenario format identifiers, checked before schema parsing for future upgrades. */
export const SCENARIO_FORMAT = 'vidtk/v1.0' as const;
export const SCENARIO_FORMATS = [SCENARIO_FORMAT] as const;
export type ScenarioFormat = (typeof SCENARIO_FORMATS)[number];

/**
 * Validate a scenario document's optional `format` identifier before strict schema
 * parsing so a future version reports an actionable upgrade error instead of field errors.
 */
export function checkScenarioFormat(raw: unknown, file: string): ScenarioFormat | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return undefined;
  }
  const { format } = raw as { format?: unknown };
  if (format === undefined) {
    return undefined;
  }
  if (typeof format !== 'string' || !SCENARIO_FORMATS.includes(format as ScenarioFormat)) {
    throw new CliError(
      `${file}: unsupported scenario format ${JSON.stringify(format)} ` +
        `(this vidtk supports ${SCENARIO_FORMATS.join(', ')}); upgrade vidtk or check the format field`,
    );
  }
  return format as ScenarioFormat;
}

/**
 * The YAML between a Markdown file's opening `---` line and the next `---` (or `...`)
 * line, or a `CliError` when the file does not start with front matter.
 */
export function frontMatter(text: string, file: string): string {
  const BOM = String.fromCharCode(0xfeff);
  const lines = (text.startsWith(BOM) ? text.slice(BOM.length) : text).split(/\r?\n/);
  if (lines[0]?.trimEnd() !== '---') {
    throw new CliError(`${file}: a Markdown scenario starts with a --- line of YAML front matter`);
  }
  const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line));
  if (end < 0) {
    throw new CliError(`${file}: its front matter has no closing --- line`);
  }
  return lines.slice(1, end).join('\n');
}

/** A scenario or settings file's document, parsed but not yet validated. */
export function parseDocument(text: string, file: string): unknown {
  const yaml = MARKDOWN.has(extname(file).toLowerCase()) ? frontMatter(text, file) : text;
  return parseYaml(yaml, file);
}

/** Read and parse a scenario or settings file; `what` names it in the error. */
export function readDocument(file: string, what = 'scenario'): unknown {
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    const why = (error as NodeJS.ErrnoException).code ?? 'unreadable';
    throw new CliError(`cannot read ${what} ${file} (${why}); check the path`, undefined, {
      cause: error,
    });
  }
  return parseDocument(text, file);
}

/** The backend a document names once overrides apply, or the default. */
export function documentBackend(
  raw: unknown,
  file: string,
  overrides: readonly Override[] = [],
): Backend {
  const document = withOverrides(raw, overrides) as { video?: { backend?: unknown } };
  const named = document.video?.backend ?? DEFAULTS.video.backend;
  if (!(BACKENDS as readonly unknown[]).includes(named)) {
    throw new CliError(
      `${file}: video.backend is ${JSON.stringify(named)}; it is one of ${BACKENDS.join(', ')}`,
    );
  }
  return named as Backend;
}
