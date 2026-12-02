import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { CliError } from '../src/core/errors.js';
import { expandVars, parseScenario, stepLabel } from '../src/scenario/terminal.js';
import { DEFAULT_PROFILE } from '../src/core/typing.js';

describe('scenario', () => {
  const file = '/demos/tool/take.yaml';

  it('fills defaults and resolves path entries against the scenario file', () => {
    const s = parseScenario('steps:\n  - run: ls\npath: [../bin]\n', file, {});
    assert.equal(s.terminal.cols, 100);
    assert.equal(s.typing.wpm, DEFAULT_PROFILE.wpm);
    assert.equal(s.terminal.font_size, 22);
    assert.deepEqual(s.resolvedPath, ['/demos/bin']);
    assert.equal(s.resolvedCwd, '/demos/tool');
    assert.equal(s.steps[0]!.hold, 1.5);
  });

  it('expands environment variables and refuses unset ones', () => {
    assert.equal(expandVars('$HOME/x/${USER}', { HOME: '/h', USER: 'u' }), '/h/x/u');
    assert.throws(() => expandVars('$NOPE'), CliError);
  });

  it('names the field of each problem', () => {
    assert.throws(
      () => parseScenario('terminal: {cols: 5}\nsteps:\n  - run: ls\n    comment: hi\n', file, {}),
      (error: Error) =>
        error.message.includes('terminal.cols') && error.message.includes('steps.0'),
    );
  });

  it('rejects unknown keys', () => {
    assert.throws(() => parseScenario('steps: [{run: ls}]\ncolums: 3\n', file, {}), /colums/);
  });

  it('labels a step by its label, else its first words', () => {
    const s = parseScenario('steps: [{run: "du -sh / --max-depth 1"}, {comment: hi}]\n', file, {});
    assert.equal(stepLabel(s.steps[0]!, 0), 'du -sh /');
    assert.equal(stepLabel(s.steps[1]!, 1), 'step 2');
  });

  it('loads the shipped examples', () => {
    const dir = join(import.meta.dirname, '../examples/terminal');
    for (const name of readdirSync(dir).filter((n) => n.endsWith('.yaml'))) {
      parseScenario(readFileSync(join(dir, name), 'utf8'), join(dir, name), { HOME: '/h' });
    }
  });
});
