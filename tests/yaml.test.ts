/** src/core/yaml.ts: the one YAML parser every document goes through. */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CliError } from '../src/core/errors.js';
import { parseYaml } from '../src/core/yaml.js';

const failure = (text: string): CliError => {
  try {
    parseYaml(text, 'demo.yaml');
  } catch (error) {
    assert.ok(error instanceof CliError);
    return error;
  }
  assert.fail('parsed');
};

describe('parseYaml', () => {
  it('parses a document', () => {
    assert.deepEqual(parseYaml('a: 1\nb: [x, y]\n', 'demo.yaml'), { a: 1, b: ['x', 'y'] });
  });

  it('names a merge conflict marker and its line, not a syntax error', () => {
    const error = failure('a: 1\n<<<<<<< HEAD\nb: 2\n=======\nb: 3\n>>>>>>> other\n');
    assert.equal(
      error.message,
      'demo.yaml: line 2 is a merge conflict marker (<<<<<<<); finish the merge',
    );
  });

  it('refuses a duplicate key, keeping the parser error as the cause', () => {
    const error = failure('a: 1\na: 2\n');
    assert.match(error.message, /^demo\.yaml: not valid YAML: /);
    assert.ok(error.cause instanceof Error);
  });

  it('takes a run of equals signs inside a value as text', () => {
    assert.deepEqual(parseYaml('rule: "======= not a marker"\n', 'demo.yaml'), {
      rule: '======= not a marker',
    });
  });
});
