/**
 * The publishing commands as a user runs them, in process: `prepare`, `check`, `embed`,
 * `referenced`, and `guide`, through the real program, its flags, its output, and its
 * exit codes, against a repository in a temporary directory and the local asset server.
 * `tests/golden/publish.tryscript.md` pins the same loop's text; this file holds the
 * flag handling and failure paths it would take many sessions to reach.
 */

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, it, vi } from 'vitest';
import { runCli } from '../src/cli/program.js';
import { renderGuide } from '../src/core/guide.js';
import { CLI_MAIN } from '../src/core/paths.js';
import { gitEnvironment } from '../src/core/tools.js';
import { type AssetServer, startAssetServer } from './fixtures/publish/asset-server.mjs';
import { git, gitInit } from './harness/git.js';

const FAKE_DELIVERIES = join(import.meta.dirname, 'fixtures', 'publish', 'fake-deliveries.mjs');
const README = '# Demo\n\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n';
const SCENARIO = 'title: "demo: a first look"\nsteps:\n  - run: ls\n';

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

/** The exit code the last run set; a run that sets none exits 0. */
const exitCode = (): number => Number(process.exitCode ?? 0);

/** Run `vidtk <args>` in process, capturing its streams and exit code. */
async function vidtk(...args: string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = undefined;
  try {
    await runCli(['node', 'vidtk', '--color=never', ...args]);
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
  const code = exitCode();
  process.exitCode = undefined;
  return { code, stdout, stderr };
}

let server: AssetServer;
let hostDir: string;
let root: string;
const home = process.cwd();
beforeAll(async () => {
  hostDir = mkdtempSync(join(tmpdir(), 'vidtk-host-'));
  server = await startAssetServer(hostDir);
});
afterAll(async () => {
  await server.close();
  rmSync(hostDir, { recursive: true, force: true });
});
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vidtk-cli-'));
  gitInit(root);
  writeFileSync(join(root, 'README.md'), README);
  writeFileSync(join(root, 'demo.yaml'), SCENARIO);
  execFileSync(process.execPath, [FAKE_DELIVERIES, join(root, 'out'), 'demo']);
  for (const name of readdirSync(hostDir)) {
    rmSync(join(hostDir, name));
  }
  process.chdir(root);
});
afterEach(() => {
  process.chdir(home);
  rmSync(root, { recursive: true, force: true });
});

const base = (): string => `${server.base}/o/r/releases/download/demos/`;

/** Prepare, and return the set's manifest path and file names. */
async function prepare(...flags: string[]): Promise<{ manifest: string; files: string[] }> {
  const run = await vidtk('--json', 'prepare', 'demo.yaml', ...flags);
  assert.equal(run.code, 0, run.stderr);
  const result = JSON.parse(run.stdout) as { manifest: string; members: { path: string }[] };
  return { manifest: result.manifest, files: result.members.map((m) => m.path) };
}

const upload = (files: string[]): void => {
  mkdirSync(hostDir, { recursive: true });
  for (const file of files) {
    copyFileSync(file, join(hostDir, file.split('/').at(-1)!));
  }
};

describe('prepare', () => {
  it('names the host once, and only a host it can name', async () => {
    const cases: [string[], RegExp][] = [
      [['--base-url', 'https://a/', '--repo', 'o/r'], /name the host once/],
      [['--repo', 'o/r'], /--repo and --tag go together/],
      [['--repo', 'o/r/x', '--tag', 't'], /--repo takes <owner>\/<repo>/],
      [['--release-url', 'https://example.com/x'], /--release-url takes a GitHub release/],
      [['--base-url', 'https://example.com/x'], /ending in \//],
    ];
    for (const [flags, message] of cases) {
      const run = await vidtk('prepare', 'demo.yaml', ...flags);
      assert.equal(run.code, 2, flags.join(' '));
      assert.match(run.stderr, message);
    }
  });

  it('prints gh steps for a release, whichever way it is named, and none otherwise', async () => {
    for (const flags of [
      ['--repo', 'o/r', '--tag', 'demos'],
      ['--release-url', 'https://github.com/o/r/releases/tag/demos'],
      ['--base-url', 'https://github.com/o/r/releases/download/demos/'],
    ]) {
      const run = await vidtk('prepare', 'demo.yaml', ...flags);
      assert.equal(run.code, 0, run.stderr);
      assert.match(run.stdout, /\n {3}gh release upload demos out\/sets\/demo-\w+\.webp /);
      assert.match(run.stdout, /--repo o\/r\n/);
    }
    const generic = await vidtk('prepare', 'demo.yaml', '--base-url', 'https://a.example/d/');
    assert.ok(!generic.stdout.includes('gh '), generic.stdout);
    const plain = await vidtk('prepare', 'demo.yaml');
    assert.match(plain.stdout, /vidtk check '<base-url>' --manifest/);
  });

  it('warns when the GIF is over its budget and shows the still', async () => {
    execFileSync(process.execPath, [FAKE_DELIVERIES, 'out', 'demo', '--gif-bytes', '3000']);
    const run = await vidtk('prepare', 'demo.yaml', '--set', 'video.gif.max_bytes=1000');
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stdout, /the <img> shows the still: the GIF is /);
  });
});

describe('check, embed, and referenced', () => {
  it('runs the loop: a failed check, then embed, the committed check, and pruning', async () => {
    const { manifest, files } = await prepare();
    const absent = await vidtk('check', base(), '--manifest', manifest);
    assert.equal(absent.code, 1);
    assert.match(absent.stdout, /none of the set's 5 files is at/);
    upload(files);
    const json = await vidtk('--json', 'check', base(), '--manifest', manifest);
    assert.equal(json.code, 0, json.stdout);
    const result = JSON.parse(json.stdout) as { remote: { verdict: string }[]; notes: string[] };
    assert.equal(result.remote[0]!.verdict, 'complete');
    assert.equal(result.notes.length, 1);

    const shown = await vidtk('embed', base(), '--manifest', manifest, '--settings', 'demo.yaml');
    assert.match(shown.stdout, /^<!-- vidtk:demo -->\n<picture>/);
    const written = await vidtk(
      'embed',
      base(),
      '--manifest',
      manifest,
      '--settings',
      'demo.yaml',
      '--release',
      'demos',
      '--write',
    );
    assert.equal(written.code, 0, written.stderr);
    assert.match(
      written.stdout,
      /^embedded set \w+ of demo in README\.md\nwrote docs\/demos\/demo\.json\n$/,
    );
    const again = await vidtk(
      'embed',
      base(),
      '--manifest',
      manifest,
      '--settings',
      'demo.yaml',
      '--write',
    );
    assert.match(
      again.stdout,
      /README\.md already embeds set \w+ of demo\ndocs\/demos\/demo\.json is unchanged/,
    );

    const committed = await vidtk('check');
    assert.equal(committed.code, 0, committed.stdout);
    assert.match(committed.stdout, /^demo checks passed: docs\/demos\/demo\.json\n$/);
    const remote = await vidtk('check', '--remote');
    assert.equal(remote.code, 0, remote.stdout);
    assert.match(remote.stdout, /complete at /);

    const referenced = await vidtk('referenced', 'README.md');
    assert.match(referenced.stdout, /^demo-[0-9a-f]{12}\n$/);
    execFileSync(process.execPath, [FAKE_DELIVERIES, 'out', 'demo', '--take', 'take-2']);
    await prepare();
    const prune = await vidtk('referenced', 'README.md', '--unreferenced', 'out/sets');
    assert.equal(prune.stdout.trim().split('\n').length, 5);
    assert.ok(!prune.stdout.includes(referenced.stdout.trim()));
    const none = await vidtk('referenced', 'README.md', '--unreferenced', 'missing.txt');
    assert.equal(none.code, 2);
    assert.match(none.stderr, /missing\.txt does not exist: name a file, or - for standard input/);
  });

  it('reads members from their own URLs, as attachments have, through the whole loop', async () => {
    const { manifest, files } = await prepare();
    // Each member under an opaque id, as GitHub names an attachment; the manifest stays home.
    const flags = files
      .filter((file) => !file.endsWith('.json'))
      .flatMap((file, i) => {
        const id = `0c1d2e3f-000${i}`;
        copyFileSync(file, join(hostDir, id));
        return ['--url', `${file.split('/').at(-1)!}=${server.base}/user-attachments/assets/${id}`];
      });
    const usage = await vidtk('check', '--url', 'webp=https://h/x');
    assert.equal(usage.code, 2);
    assert.match(usage.stderr, /--url goes with --manifest/);
    const unserved = await vidtk('embed', '--manifest', manifest, '--settings', 'demo.yaml');
    assert.equal(unserved.code, 2);
    assert.match(unserved.stderr, /have no URL: give the base URL/);

    const json = await vidtk('--json', 'check', '--manifest', manifest, ...flags);
    assert.equal(json.code, 0, json.stdout);
    const result = JSON.parse(json.stdout) as {
      remote: { verdict: string; baseUrl: string | null; members: unknown[] }[];
      notes: string[];
    };
    assert.deepEqual(
      [result.remote[0]!.verdict, result.remote[0]!.baseUrl, result.remote[0]!.members.length],
      ['complete', null, 4],
    );
    assert.deepEqual(result.notes, [], 'attachments are typed image/*, which PyPI shows');
    const written = await vidtk(
      'embed',
      '--manifest',
      manifest,
      ...flags,
      '--settings',
      'demo.yaml',
      '--write',
    );
    assert.equal(written.code, 0, written.stderr);
    const remote = await vidtk('check', '--remote');
    assert.equal(remote.code, 0, remote.stdout);
    assert.match(remote.stdout, /complete at its member URLs/);
    const referenced = await vidtk('referenced', 'README.md');
    assert.match(referenced.stdout, /^demo-[0-9a-f]{12}\n$/);
  });

  it('refuses what it cannot use, with a usage error', async () => {
    const { manifest } = await prepare();
    const cases: [string[], RegExp][] = [
      [['embed', 'not-a-url', '--manifest', manifest], /<base-url> is an absolute http/],
      [
        ['embed', base(), '--manifest', 'nope.json'],
        /nope\.json does not exist: name the manifest/,
      ],
      [['check', 'ftp://x/'], /<base-url> is an absolute http/],
      [['referenced', '-', '--unreferenced', '-'], /only one input can be standard input/],
      [['embed', base(), '--manifest', manifest, '--write'], /alt text/],
    ];
    for (const [args, message] of cases) {
      const run = await vidtk(...args);
      assert.equal(run.code, 2, args.join(' '));
      assert.match(run.stderr, message);
    }
  });

  it('fails the committed check on a README with no declaration, and says so in JSON', async () => {
    const run = await vidtk('--json', 'check');
    assert.equal(run.code, 1);
    const result = JSON.parse(run.stdout) as { ok: boolean; problems: string[] };
    assert.equal(result.ok, false);
    assert.match(result.problems[0]!, /block, but no declaration/);
    writeFileSync('README.md', '# Demo\n');
    const empty = await vidtk('check');
    assert.equal(empty.code, 0);
    assert.match(empty.stdout, /no demo set is declared/);
  });
});

describe('pruning', () => {
  /** The shell lines of github.md's prune step, which the guide tells a user to run. */
  function pruneSteps(): string[] {
    const step = /\*\*Prune, later\.\*\*[\s\S]*?```sh\n([\s\S]*?)```/.exec(
      renderGuide('github').text,
    );
    assert.ok(step, 'github.md has a prune step');
    return step[1]!
      .replace(/\\\n\s*/g, ' ')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line !== '' && !line.startsWith('#'));
  }

  it('lists, run as the guide says, no set that main or a branch embeds', async () => {
    // Main embeds the first set and this branch the second; the third is embedded nowhere.
    const keys: string[] = [];
    for (const take of ['take-1', 'take-2', 'take-3']) {
      execFileSync(process.execPath, [FAKE_DELIVERIES, 'out', 'demo', '--take', take]);
      const { manifest } = await prepare();
      keys.push(basename(manifest, '.json'));
      if (take !== 'take-3') {
        const run = await vidtk(
          'embed',
          base(),
          '--manifest',
          manifest,
          '--settings',
          'demo.yaml',
          '--write',
        );
        assert.equal(run.code, 0, run.stderr);
      }
      if (take === 'take-1') {
        git(root, 'add', 'README.md', 'docs', 'demo.yaml');
        git(root, 'commit', '-q', '-m', 'Show the first set');
        git(root, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
      }
    }
    // The release's listing, as the guide's gh release view writes it.
    writeFileSync('assets.txt', `${readdirSync('out/sets').join('\n')}\n`);
    const bin = mkdtempSync(join(tmpdir(), 'vidtk-bin-'));
    try {
      writeFileSync(
        join(bin, 'vidtk'),
        `#!/bin/sh\nexec "${process.execPath}" "${CLI_MAIN}" "$@"\n`,
        {
          mode: 0o755,
        },
      );
      const listed = new Set<string>();
      const local = pruneSteps().filter((line) => !line.startsWith('gh '));
      assert.ok(
        local.some((line) => line.includes('vidtk referenced')),
        local.join('\n'),
      );
      for (const line of local) {
        const run = spawnSync('sh', ['-c', line], {
          cwd: root,
          encoding: 'utf8',
          env: { ...gitEnvironment(), PATH: `${bin}:${process.env.PATH ?? ''}` },
        });
        assert.equal(run.status, 0, `${line}\n${run.stderr}`);
        run.stdout
          .split('\n')
          .filter(Boolean)
          .forEach((name) => listed.add(name));
      }
      // Deleting every name listed deletes the old set whole, and nothing either README shows.
      assert.deepEqual(
        [...listed].sort(),
        readdirSync('out/sets')
          .filter((name) => name.startsWith(`${keys[2]!}.`))
          .sort(),
      );
    } finally {
      rmSync(bin, { recursive: true, force: true });
    }
  });

  it('reads each file on its own: an unclosed fence in one hides nothing in the next', async () => {
    writeFileSync('NOTES.md', 'Notes\n\n```sh\nvidtk make demo.yaml\n');
    writeFileSync('README.md', '![demo](https://h.example/d/demo-0123456789ab.webp)\n');
    const run = await vidtk('referenced', 'NOTES.md', 'README.md');
    assert.equal(run.code, 0, run.stderr);
    assert.equal(run.stdout, 'demo-0123456789ab\n');
  });

  it('keeps a set of any id length, and prints each step with the scenario’s settings', async () => {
    writeFileSync('demo.yaml', `${SCENARIO}publish: { set_id_length: 16 }\n`);
    const run = await vidtk('--json', 'prepare', 'demo.yaml', '--base-url', base());
    assert.equal(run.code, 0, run.stderr);
    const result = JSON.parse(run.stdout) as {
      manifest: string;
      next: { command: string | null }[];
    };
    const calls = result.next
      .flatMap((step) => (step.command === null ? [] : step.command.split(/&&|\|/)))
      .map((call) => call.trim())
      .filter((call) => call.startsWith('vidtk '));
    assert.ok(calls.length >= 3, calls.join('\n'));
    for (const call of calls) {
      assert.match(call, / --settings demo\.yaml( |$)/, call);
    }
    const written = await vidtk(
      'embed',
      base(),
      '--manifest',
      result.manifest,
      '--settings',
      'demo.yaml',
      '--write',
    );
    assert.equal(written.code, 0, written.stderr);
    // Typed by hand, without the settings, the command still keeps the set the README shows.
    const prune = await vidtk('referenced', 'README.md', '--unreferenced', 'out/sets');
    assert.equal(prune.code, 0, prune.stderr);
    assert.equal(prune.stdout, '');
  });
});

describe('guide', () => {
  it('lists the topics and prints one', async () => {
    const list = await vidtk('guide');
    assert.match(list.stdout, /^ {2}encoding {2,}Encoding Guide$/m);
    const github = await vidtk('--json', 'guide', 'github');
    const parsed = JSON.parse(github.stdout) as { topic: string; text: string };
    assert.equal(parsed.topic, 'github');
    assert.match(parsed.text, /<picture>/);
  });
});
