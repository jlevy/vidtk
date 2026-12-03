import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { commandEnv } from '../src/backends/terminal/driver.js';
import { allowlistedEnv } from '../src/core/env.js';
import { parseScenario } from '../src/scenario/terminal.js';

const parent = {
  HOME: '/h',
  PATH: '/usr/bin',
  LC_ALL: 'C',
  GITHUB_TOKEN: 'secret',
  AWS_SECRET_ACCESS_KEY: 'k',
  EXTRA: 'x',
};

describe('command environment', () => {
  it('passes only the allowlist and the scenario’s pass_env names', () => {
    assert.deepEqual(allowlistedEnv(parent), { HOME: '/h', PATH: '/usr/bin', LC_ALL: 'C' });
    assert.equal(allowlistedEnv(parent, ['EXTRA']).EXTRA, 'x');
  });

  it('gives commands the terminal size, the scenario’s variables, and its PATH prefix, and no secret', () => {
    const scenario = parseScenario(
      'terminal: {cols: 90, rows: 20}\npath: [bin]\nenv: {MODE: demo}\nsteps: [{run: ls}]\n',
      '/d/s.yaml',
      {},
    );
    const env = commandEnv(scenario, parent);
    assert.equal(env.COLUMNS, '90');
    assert.equal(env.LINES, '20');
    assert.equal(env.MODE, 'demo');
    assert.equal(env.PATH, '/d/bin:/usr/bin');
    assert.ok(!('GITHUB_TOKEN' in env) && !('AWS_SECRET_ACCESS_KEY' in env) && !('EXTRA' in env));
  });

  it('refuses a pass_env entry that is not a variable name', () => {
    assert.throws(
      () => parseScenario('pass_env: ["A=B"]\nsteps: [{run: ls}]\n', '/d/s.yaml', {}),
      /pass_env/,
    );
  });
});
