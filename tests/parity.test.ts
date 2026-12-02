/**
 * CLI parity (a deliberate improvement on `tbd guidelines golden-testing-guidelines`,
 * recorded in docs/development.md): every command the program registers has a golden
 * session that runs it, or an entry here naming the test that covers it and why a golden
 * cannot. A new command without either fails this test.
 */

import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { program } from '../src/cli/program.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';

/** Commands a golden cannot run: what covers each, and why. */
const EXEMPT: Record<string, { coveredBy: string; reason: string }> = {
  doctor: {
    coveredBy: 'scripts/zero-install.ts',
    reason: 'its output names the host’s programs and their versions',
  },
  fonts: {
    coveredBy: 'tests/e2e.test.ts',
    reason: 'it downloads the stage fonts over the network',
  },
  serve: {
    coveredBy: 'tests/e2e.test.ts',
    reason: 'it serves the stage until Ctrl-C; render starts the same server',
  },
  __drive: {
    coveredBy: 'tests/e2e.test.ts',
    reason: 'it is the recorded session itself, run by take inside asciinema',
  },
};

const goldens = readdirSync(join(PACKAGE_ROOT, 'tests', 'golden'))
  .filter((name) => name.endsWith('.tryscript.md'))
  .map((name) => readFileSync(join(PACKAGE_ROOT, 'tests', 'golden', name), 'utf8'))
  .join('\n');

/** Whether some golden's command line runs `vidtk <command>`, global options allowed. */
function runInGolden(command: string): boolean {
  return new RegExp(`^\\$ .*\\bvidtk(?: --?[\\w-]+(?:[ =][\\w-]+)?)* ${command}\\b`, 'm').test(
    goldens,
  );
}

describe('CLI parity', () => {
  const commands = program().commands.map((command) => command.name());

  it('registers commands to check', () => {
    assert.ok(commands.length > 0);
  });

  it('runs every command in a golden, or names what covers it and why', () => {
    const missing = commands.filter((name) => !runInGolden(name) && !(name in EXEMPT));
    assert.deepEqual(missing, [], 'add a golden session, or an exemption with its reason');
  });

  it('keeps no exemption that a golden or the program has made stale', () => {
    for (const [name, exemption] of Object.entries(EXEMPT)) {
      assert.ok(commands.includes(name), `${name} is not a command`);
      assert.ok(!runInGolden(name), `${name} has a golden now; drop its exemption`);
      assert.ok(existsSync(join(PACKAGE_ROOT, exemption.coveredBy)), exemption.coveredBy);
    }
  });
});
