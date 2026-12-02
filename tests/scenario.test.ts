import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { CliError } from '../src/core/errors.js';
import { parseScenario, stepHold, stepLabel } from '../src/scenario/terminal.js';
import { expandVars } from '../src/scenario/vars.js';
import { DEFAULTS } from '../src/core/settings.js';
import { DEFAULT_PROFILE } from '../src/core/typing.js';

describe('scenario', () => {
  const file = '/demos/tool/take.yaml';

  it('fills defaults and resolves path entries against the scenario file', () => {
    const s = parseScenario(
      'steps:\n  - run: ls\n  - run: pwd\n    hold: 4\npath: [../bin]\n',
      file,
      {},
    );
    assert.equal(s.terminal.cols, DEFAULTS.terminal.cols);
    assert.equal(s.typing.wpm, DEFAULT_PROFILE.wpm);
    assert.deepEqual(s.resolvedPath, ['/demos/bin']);
    assert.equal(s.resolvedCwd, '/demos/tool');
    assert.equal(stepHold(s, s.steps[0]!), DEFAULTS.hold, 'a step without hold takes the default');
    assert.equal(stepHold(s, s.steps[1]!), 4, "a step's own hold wins");
  });

  it('applies overrides over the file and records each source', () => {
    const s = parseScenario('hold: 2\nvideo: {fps: 30}\nsteps:\n  - run: ls\n', file, {}, [
      { key: 'video.fps', value: 24 },
    ]);
    assert.equal(s.video.fps, 24);
    assert.equal(stepHold(s, s.steps[0]!), 2);
    const source = (key: string) => s.sources.find((x) => x.key === key)?.source;
    assert.equal(source('video.fps'), 'flag');
    assert.equal(source('hold'), 'file');
    assert.equal(source('video.gif.fps'), 'default');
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
