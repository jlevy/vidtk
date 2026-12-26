/** The command line's error, exit-code, colour, and command-reporting decisions, in process. */

import assert from 'node:assert/strict';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';
import { afterEach, describe, it, vi } from 'vitest';
import { context, stem } from '../src/cli/lib/context.js';
import { createOutput, type GlobalOptions, reportCommands } from '../src/cli/lib/output.js';
import { COMMAND_END, COMMAND_START, commandLine, spawn, spawnSync } from '../src/core/commands.js';
import { globalsFromArgv } from '../src/cli/program.js';
import { CliError, describeError, EXIT_USAGE, exitCodeFor } from '../src/core/errors.js';

describe('scenario stems', () => {
  it('strips compound .vidtk.* scenario suffixes as one unit', () => {
    assert.equal(stem('quick.vidtk.md'), 'quick');
    assert.equal(stem('/a/b/quick.vidtk.md'), 'quick');
    assert.equal(stem('notes.vidtk.markdown'), 'notes');
    assert.equal(stem('tour.vidtk.yaml'), 'tour');
    assert.equal(stem('tour.vidtk.yml'), 'tour');
    assert.equal(stem('Quick.VIDTK.MD'), 'Quick');
    assert.equal(stem('foo.bar.vidtk.yaml'), 'foo.bar');
  });

  it('keeps plain extensions and non-compound names working without empty stems', () => {
    assert.equal(stem('quick.md'), 'quick');
    assert.equal(stem('tour.yaml'), 'tour');
    assert.equal(stem('vidtk.md'), 'vidtk');
    assert.equal(stem('.vidtk.md'), '.vidtk');
    assert.equal(stem('out/quick.take'), 'quick');
  });

  it('keeps context import exercised', () => {
    assert.equal(typeof context, 'function');
  });
});

describe('exit codes', () => {
  it('are a CliError’s own, 2 for a path the user named, and 1 for anything unexpected', () => {
    assert.equal(exitCodeFor(new CliError('check failed', 1)), 1);
    assert.equal(exitCodeFor(new CliError('bad flag')), EXIT_USAGE);
    assert.equal(exitCodeFor(Object.assign(new Error('gone'), { code: 'ENOENT' })), 2);
    assert.equal(exitCodeFor(new TypeError('a bug')), 1);
    assert.equal(exitCodeFor('thrown text'), 1);
  });

  it('print one line, or with --verbose the stack and every cause', () => {
    const root = new Error('connection reset');
    const error = new CliError('could not read the set', 1, { cause: root });
    assert.equal(describeError(error, false), 'could not read the set');
    const verbose = describeError(error, true);
    assert.match(verbose, /could not read the set\n {4}at /);
    assert.match(verbose, /\ncaused by: Error: connection reset/);
  });
});

describe('global options before parsing', () => {
  it('read --color in both spellings', () => {
    assert.equal(globalsFromArgv(['node', 'vidtk', '--color', 'never', 'doctor']).color, 'never');
    assert.equal(globalsFromArgv(['node', 'vidtk', '--color=always']).color, 'always');
    assert.equal(globalsFromArgv(['node', 'vidtk', '--color', 'sometimes']).color, 'auto');
  });

  it('read --debug as --verbose too', () => {
    const globals = globalsFromArgv(['node', 'vidtk', '--debug', 'doctor']);
    assert.equal(globals.debug, true);
    assert.equal(globals.verbose, true);
  });
});

/** Every message published on both command channels while `run` runs. */
async function announced(run: () => Promise<void> | void): Promise<unknown[]> {
  const seen: unknown[] = [];
  const record = (message: unknown): void => {
    seen.push(message);
  };
  subscribe(COMMAND_START, record);
  subscribe(COMMAND_END, record);
  try {
    await run();
  } finally {
    unsubscribe(COMMAND_START, record);
    unsubscribe(COMMAND_END, record);
  }
  return seen;
}

const EXIT_3 = ['-e', 'process.exit(3)'];

describe('every program vidtk runs is announced', () => {
  it('as it starts and as it ends, for spawnSync', async () => {
    const seen = await announced(() => {
      spawnSync(process.execPath, EXIT_3, { cwd: process.cwd() });
      spawnSync('vidtk-no-such-program', []);
    });
    assert.deepEqual(seen.slice(0, 2), [
      { program: process.execPath, args: EXIT_3, cwd: process.cwd() },
      { program: process.execPath, status: 3, signal: null },
    ]);
    assert.match(String((seen[3] as { error?: string }).error), /ENOENT/);
  });

  it('and for spawn, when the child exits', async () => {
    const seen = await announced(
      () =>
        new Promise<void>((done) => {
          spawn(process.execPath, EXIT_3).once('close', () => {
            done();
          });
        }),
    );
    assert.deepEqual(seen, [
      { program: process.execPath, args: EXIT_3 },
      { program: process.execPath, status: 3, signal: null },
    ]);
  });

  it('as a line to paste into a shell', () => {
    assert.equal(
      commandLine({ program: 'git', args: ['commit', '-m', "it's done"], cwd: '/a b' }),
      "cd '/a b' && git commit -m 'it'\\''s done'",
    );
  });
});

describe('--verbose and --debug', () => {
  const options = (overrides: Partial<GlobalOptions>): GlobalOptions => ({
    json: false,
    quiet: false,
    verbose: false,
    debug: false,
    color: 'never',
    ...overrides,
  });

  /** What `reportCommands` prints on stderr while one program that exits 3 runs. */
  function printed(globals: GlobalOptions): string {
    const write = vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
    const stop = reportCommands(globals);
    try {
      spawnSync(process.execPath, EXIT_3);
      // Read before mockRestore, which clears the calls.
      return write.mock.calls.map((call) => String(call[0])).join('');
    } finally {
      stop();
      write.mockRestore();
    }
  }

  it('print nothing by default, the command line at --verbose, and how it ended at --debug', () => {
    const line = commandLine({ program: process.execPath, args: EXIT_3 });
    assert.equal(printed(options({})), '');
    assert.equal(printed(options({ verbose: true })), `+ ${line}\n`);
    assert.equal(printed(options({ verbose: true, debug: true })), `+ ${line}\n  → exit 3\n`);
  });

  it('stop printing when the run ends', () => {
    printed(options({ verbose: true, debug: true }));
    assert.equal(printed(options({})), '');
  });
});

describe('colours', () => {
  const saved = {
    stdout: process.stdout.isTTY,
    stderr: process.stderr.isTTY,
    NO_COLOR: process.env.NO_COLOR,
    FORCE_COLOR: process.env.FORCE_COLOR,
  };
  afterEach(() => {
    process.stdout.isTTY = saved.stdout;
    process.stderr.isTTY = saved.stderr;
    for (const name of ['NO_COLOR', 'FORCE_COLOR'] as const) {
      if (saved[name] === undefined) {
        Reflect.deleteProperty(process.env, name);
      } else {
        process.env[name] = saved[name];
      }
    }
  });

  it('colour results by whether stdout is a terminal, not stderr', () => {
    Reflect.deleteProperty(process.env, 'NO_COLOR');
    Reflect.deleteProperty(process.env, 'FORCE_COLOR');
    const options = {
      json: false,
      quiet: false,
      verbose: false,
      debug: false,
      color: 'auto' as const,
    };
    process.stdout.isTTY = false;
    process.stderr.isTTY = true;
    assert.equal(createOutput(options).colors.success('ok'), 'ok');
    process.stdout.isTTY = true;
    process.stderr.isTTY = false;
    assert.notEqual(createOutput(options).colors.success('ok'), 'ok');
  });
});
