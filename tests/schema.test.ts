/**
 * The scenario envelope (src/scenario/envelope.ts) and the JSON Schemas generated from the
 * zod models (src/scenario/schema.ts): a Markdown scenario reads as its front matter, the
 * backend picks the schema, and the committed `schemas/*.schema.json` are what
 * `vidtk schema` prints now.
 */

import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { knownKeys } from '../src/cli/lib/settings.js';
import {
  checkScenarioFormat,
  documentBackend,
  frontMatter,
  parseDocument,
  SCENARIO_FORMAT,
} from '../src/scenario/envelope.js';
import { loadAnyScenario } from '../src/scenario/load.js';
import { scenarioJsonSchema, schemaText, targetMapJsonSchema } from '../src/scenario/schema.js';
import { loadScenario } from '../src/scenario/terminal.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-envelope-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(name: string, text: string): string {
  const file = join(root, name);
  writeFileSync(file, text);
  return file;
}

describe('the scenario envelope', () => {
  it('reads a Markdown file as its front matter, and never its body', () => {
    assert.equal(frontMatter('---\na: 1\n---\nbody: [unclosed\n', 'x.md'), 'a: 1');
    assert.equal(frontMatter('﻿---\r\na: 1\r\n...\r\n', 'x.md'), 'a: 1');
    assert.deepEqual(parseDocument('---\na: 1\n---\n# Title\n', 'x.md'), { a: 1 });
    assert.deepEqual(parseDocument('a: 1\n', 'x.yaml'), { a: 1 });
  });

  it('refuses a Markdown file without front matter, or with it unclosed', () => {
    assert.throws(() => frontMatter('# Title\n', 'x.md'), /starts with a --- line/);
    assert.throws(() => frontMatter('---\na: 1\n', 'x.md'), /no closing --- line/);
  });

  it('takes the backend from video.backend, an override, or the terminal default', () => {
    assert.equal(documentBackend({}, 'x'), 'terminal');
    assert.equal(documentBackend({ video: { backend: 'chrome' } }, 'x'), 'chrome');
    assert.equal(
      documentBackend({ video: { backend: 'chrome' } }, 'x', [
        { key: 'video.backend', value: 'macos' },
      ]),
      'macos',
    );
    assert.throws(() => documentBackend({ video: { backend: 7 } }, 'x'), /video\.backend is 7/);
  });

  it('loads a terminal scenario written as Markdown', () => {
    const file = write(
      'demo.vidtk.md',
      `---\nformat: ${SCENARIO_FORMAT}\ntitle: Markdown\nsteps:\n  - run: echo hi\n---\n\n# Demo\n\nWhat it shows.\n`,
    );
    const loaded = loadAnyScenario(file, {});
    assert.equal(loaded.backend, 'terminal');
    assert.equal(loaded.scenario.format, SCENARIO_FORMAT);
    assert.equal(loaded.scenario.title, 'Markdown');
    assert.equal(loadScenario(file, {}).steps.length, 1);
  });

  it('accepts optional format: vidtk/v1.0 and reports unsupported future versions before schema errors', () => {
    assert.equal(checkScenarioFormat({ format: SCENARIO_FORMAT }, 'x.vidtk.md'), SCENARIO_FORMAT);
    assert.equal(checkScenarioFormat({}, 'x.vidtk.md'), undefined);
    assert.equal(checkScenarioFormat(null, 'x.vidtk.md'), undefined);
    const gui = write(
      'future.vidtk.md',
      '---\nformat: vidtk/v2.0\nvideo: { backend: future_backend }\nfuture_field: true\n---\n',
    );
    assert.throws(
      () => loadAnyScenario(gui, {}),
      /unsupported scenario format "vidtk\/v2\.0".*vidtk\/v1\.0.*upgrade vidtk/,
    );
    assert.throws(
      () => knownKeys({ format: 'vidtk/v2.0', future_field: true }, 'future.vidtk.md'),
      /unsupported scenario format "vidtk\/v2\.0"/,
    );
    assert.throws(
      () => checkScenarioFormat({ format: 1 }, 'bad.vidtk.md'),
      /unsupported scenario format 1/,
    );
    const guiV1 = write(
      'ok.vidtk.md',
      `---\nformat: ${SCENARIO_FORMAT}\nurl: http://x/\nvideo: { backend: chrome }\nsteps: [{ hold: 1 }]\n---\n`,
    );
    const loaded = loadAnyScenario(guiV1, {});
    assert.equal(loaded.backend, 'chrome');
    assert.equal(loaded.scenario.format, SCENARIO_FORMAT);
  });

  it('refuses a GUI scenario where only a terminal one will do, and the reverse', () => {
    const gui = write(
      'gui.yaml',
      'url: http://x/\nvideo: { backend: chrome }\nsteps: [{ hold: 1 }]\n',
    );
    assert.throws(() => loadScenario(gui, {}), /a chrome scenario; this command takes terminal/);
    assert.throws(
      () => loadAnyScenario(gui, {}, [{ key: 'video.backend', value: 'terminal' }]),
      /steps\.0/,
      'with the backend overridden to terminal, a GUI step is not a terminal one',
    );
  });
});

describe('the committed JSON Schemas', () => {
  it('are what `vidtk schema` prints', () => {
    for (const [file, schema] of [
      ['schemas/scenario.schema.json', scenarioJsonSchema()],
      ['schemas/targets.schema.json', targetMapJsonSchema()],
    ] as const) {
      assert.equal(
        readFileSync(join(PACKAGE_ROOT, file), 'utf8'),
        schemaText(schema),
        `${file} is stale: run \`node dist/src/cli/main.js schema > ${file}\` (add --targets for the map)`,
      );
    }
  });

  it('offer a terminal and a GUI scenario, each refusing unknown fields', () => {
    const schema = scenarioJsonSchema() as {
      anyOf: { properties: Record<string, unknown>; additionalProperties: boolean }[];
    };
    assert.equal(schema.anyOf.length, 2);
    for (const branch of schema.anyOf) {
      assert.equal(branch.additionalProperties, false);
      assert.ok('steps' in branch.properties);
    }
    assert.ok('url' in schema.anyOf[1]!.properties, 'the GUI branch opens a page');
  });
});
