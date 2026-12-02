/** The one YAML reader: merge conflicts and bad YAML are input to fix, by file and line. */

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { CliError, EXIT_USAGE } from '../src/core/errors.js';
import { parseYamlFile, parseYamlValue } from '../src/core/yaml.js';

/** The CliError `run` throws. */
function refusal(run: () => unknown): CliError {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof CliError);
    return error;
  }
  assert.fail('expected a CliError');
}

describe('parseYamlFile', () => {
  it('parses YAML', () => {
    assert.deepEqual(parseYamlFile('title: demo\nsteps:\n  - run: ls\n', 'demo.yaml'), {
      title: 'demo',
      steps: [{ run: 'ls' }],
    });
  });

  it('refuses an unresolved merge conflict at the line of its first marker', () => {
    const text = 'title: demo\n<<<<<<< HEAD\nfps: 30\n=======\nfps: 25\n>>>>>>> theirs\n';
    const error = refusal(() => parseYamlFile(text, 'demo.yaml'));
    assert.equal(error.exitCode, EXIT_USAGE);
    assert.match(error.message, /^demo\.yaml:2: an unresolved merge conflict \(<{7}\)/);
  });

  it('accepts seven of a character that is not a whole marker', () => {
    assert.deepEqual(parseYamlFile('note: "======="\nrule: =======x\n', 'a.yaml'), {
      note: '=======',
      rule: '=======x',
    });
  });
});

describe('parseYamlValue', () => {
  it('makes a value that is not YAML input to fix, keeping the parser’s error', () => {
    const error = refusal(() => parseYamlValue('[1, 2', '--set title'));
    assert.equal(error.exitCode, EXIT_USAGE);
    assert.match(error.message, /^--set title: not valid YAML: /);
    assert.ok(error.cause instanceof Error);
  });
});
