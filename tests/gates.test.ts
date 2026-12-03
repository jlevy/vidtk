/**
 * The gate programs' decisions, each with an input it must accept and one it must refuse
 * (`tbd guidelines ci-and-gates-rules`, Keep a Known Violation).
 */

import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, it } from 'vitest';
import { advisories, advisoryProblems, type Advisory } from '../scripts/check-advisories.js';
import { subjectProblem } from '../scripts/check-commits.mjs';
import { docProblems, FOOTER } from '../scripts/check-docs.js';
import { contractProblems, missingReports } from '../scripts/check-eslint-contract.js';
import { packProblems } from '../scripts/check-package.js';
import { ASCIINEMA, verifyDigest } from '../scripts/install-tools.js';
import { output, run } from '../scripts/lib/process.js';
import { scrubbed } from '../scripts/scrub-git-env.mjs';
import { listing, setWritable } from '../scripts/zero-install.js';
import { writeFileAtomic } from '../src/core/fsutil.js';
import { gitEnvironment } from '../src/core/tools.js';

const ADVISORY: Advisory = { id: 'GHSA-1', package: 'dev-only', severity: 'moderate', title: 'x' };
const ACCEPTED = {
  id: 'GHSA-1',
  package: 'dev-only',
  bead: 'vt-abcd',
  expires: '2026-12-31',
  reason: 'r',
};

describe('advisory gate', () => {
  it('reads moderate-or-worse advisories from an npm audit report, sorted and unique', () => {
    const via = (id: string, severity: string): object => ({
      url: `https://github.com/advisories/${id}`,
      name: 'pkg',
      severity,
      title: id,
    });
    const report = {
      vulnerabilities: {
        pkg: { via: [via('GHSA-b', 'critical'), via('GHSA-a', 'moderate'), via('GHSA-c', 'low')] },
        parent: { via: ['pkg'] },
      },
    };
    assert.deepEqual(
      advisories(report).map((a) => a.id),
      ['GHSA-a', 'GHSA-b'],
    );
    assert.throws(() => advisories({ error: 'offline' }), /no vulnerabilities object/);
  });

  it('accepts a listed advisory until it expires, and nothing in what users install', () => {
    assert.deepEqual(advisoryProblems([], [ADVISORY], [ACCEPTED], '2026-12-31'), []);
    assert.match(
      advisoryProblems([], [ADVISORY], [ACCEPTED], '2027-01-01').join(),
      /accepted until/,
    );
    assert.match(advisoryProblems([], [ADVISORY], [], '2026-12-01').join(), /is not accepted/);
    assert.match(
      advisoryProblems([ADVISORY], [ADVISORY], [ACCEPTED], '2026-12-01').join(),
      /in what users install/,
    );
  });

  it('refuses an entry that outlived its advisory or names no bead', () => {
    assert.match(advisoryProblems([], [], [ACCEPTED], '2026-12-01').join(), /no longer reported/);
    assert.match(
      advisoryProblems([], [ADVISORY], [{ ...ACCEPTED, bead: '' }], '2026-12-01').join(),
      /needs a bead/,
    );
  });
});

describe('lint contract', () => {
  it('requires each floor rule at error with its options', () => {
    const contract = { curly: ['all'], 'no-floating': [] };
    assert.deepEqual(
      contractProblems('f', { curly: [2, 'all'], 'no-floating': 'error' }, contract),
      [],
    );
    assert.deepEqual(contractProblems('f', { curly: [2, 'multi'], 'no-floating': 1 }, contract), [
      'f: curly has options ["multi"], not ["all"]',
      'f: no-floating is 1, not error',
    ]);
    assert.deepEqual(contractProblems('f', {}, { curly: [] }), ['f: curly is "off", not error']);
  });

  it('requires the probe to draw a report from each rule', () => {
    assert.deepEqual(missingReports('p', ['curly', 'curly'], ['curly']), []);
    assert.deepEqual(missingReports('p', [], ['curly']), ['p: the probe drew no curly report']);
  });
});

describe('packed package', () => {
  const manifest = { files: ['dist/src', 'skills'], bin: { vidtk: 'dist/src/cli/main.js' } };
  const tracked = ['src/cli/main.ts', 'src/core/a.ts', 'skills/vidtk/SKILL.md', 'tests/x.test.ts'];
  const good = [
    'LICENSE',
    'README.md',
    'package.json',
    'dist/src/cli/main.js',
    'dist/src/core/a.js',
    'skills/vidtk/SKILL.md',
  ];

  it('accepts exactly one module per source, the tracked files, and npm’s own', () => {
    assert.deepEqual(packProblems(good, manifest, tracked), []);
  });

  it('names a missing module, a stray file, and an unpacked bin', () => {
    const bad = [...good.filter((path) => path !== 'dist/src/cli/main.js'), 'dist/scripts/x.js'];
    assert.deepEqual(packProblems(bad, manifest, tracked), [
      'not packed: dist/src/cli/main.js',
      'packed but not expected: dist/scripts/x.js',
      'the bin dist/src/cli/main.js is not packed',
    ]);
  });
});

describe('tool install', () => {
  it('pins a binary for each runner platform', () => {
    assert.deepEqual(Object.keys(ASCIINEMA).sort(), ['darwin-arm64', 'linux-x64']);
  });

  it('refuses bytes that are not the pinned binary', () => {
    const sha256 = 'a'.repeat(64);
    assert.throws(() => {
      verifyDigest(new Uint8Array([1]), sha256, 'asciinema');
    }, /has SHA-256 [0-9a-f]{64}, not the pinned a{64}/);
  });
});

describe('zero install', () => {
  let dir = '';
  afterEach(() => {
    setWritable(dir, true);
    rmSync(dir, { recursive: true, force: true });
  });

  it('notices a changed byte and a new file, and makes the tree read-only', () => {
    dir = mkdtempSync(join(tmpdir(), 'vidtk-listing-'));
    writeFileAtomic(join(dir, 'a', 'b.js'), 'one');
    const before = listing(dir);
    assert.equal(listing(dir), before);
    writeFileAtomic(join(dir, 'a', 'b.js'), 'two');
    assert.notEqual(listing(dir), before);
    const changed = listing(dir);
    writeFileAtomic(join(dir, 'c.js'), '');
    assert.notEqual(listing(dir), changed);
    setWritable(dir, false);
    assert.equal(statSync(join(dir, 'a', 'b.js')).mode & 0o222, 0);
  });
});

describe('gate subprocesses', () => {
  it('fail loudly on a nonzero exit and a program that cannot start', () => {
    assert.equal(output('node', ['-e', 'process.stdout.write("ok")']), 'ok');
    assert.throws(() => {
      run('node', ['-e', 'process.exit(3)']);
    }, /exited 3/);
    assert.throws(() => output('vidtk-no-such-program', []), /did not start/);
  });

  it('the hook wrapper and the source drop the same Git variables', () => {
    const env = {
      GIT_DIR: '/x',
      GIT_INDEX_FILE: '/y',
      GIT_WORK_TREE: '/z',
      PATH: '/bin',
      HOME: '/h',
    };
    assert.deepEqual(scrubbed(env), gitEnvironment(env));
    assert.deepEqual(Object.keys(scrubbed(env)), ['PATH', 'HOME']);
  });

  it('no Git variable reaches a test', () => {
    assert.deepEqual(
      Object.keys(process.env).filter((name) => name.startsWith('GIT_')),
      [],
    );
  });
});

describe('commit subjects', () => {
  it('accept the conventional types, a scope, and a breaking mark', () => {
    for (const subject of [
      'feat: add x',
      'fix(cli): keep the cause',
      'process!: one gate',
      'Revert "feat: x"',
    ]) {
      assert.equal(subjectProblem(subject), undefined, subject);
    }
  });

  it('refuse a plain subject, an unknown type, and an overlong one', () => {
    assert.match(subjectProblem('Add the thing') ?? '', /is not <type>/);
    assert.match(subjectProblem('feature: add x') ?? '', /is not <type>/);
    assert.match(subjectProblem(`feat: ${'x'.repeat(80)}`) ?? '', /keep a subject to 72/);
  });
});

describe('documentation check', () => {
  const tracked = new Set(['README.md', 'docs/guide/x.md', 'src/cli/main.ts']);
  const footer = `\n<!-- ${FOOTER} -->\n`;

  it('accepts a document with the footer and links that resolve', () => {
    assert.deepEqual(
      docProblems(
        'docs/a.md',
        `[x](guide/x.md#top) [y](../src) [z](https://e.com)${footer}`,
        tracked,
      ),
      [],
    );
  });

  it('names a missing footer and a broken link, and exempts goldens from links', () => {
    assert.deepEqual(docProblems('docs/a.md', '[x](guide/gone.md)', tracked), [
      'docs/a.md: no common-doc footer',
      'docs/a.md: the link guide/gone.md names no tracked file',
    ]);
    assert.deepEqual(docProblems('tests/golden/a.tryscript.md', '[x](gone.md)', tracked), []);
  });

  it('refuses a golden that holds the recording machine’s home directory', () => {
    assert.match(
      docProblems('tests/golden/a.tryscript.md', 'wrote /Users/someone/demo.mp4', tracked).join(),
      /machine-specific path \/Users\/someone/,
    );
  });
});
