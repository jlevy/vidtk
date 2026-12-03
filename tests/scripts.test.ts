import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'vitest';
import { compare } from '../scripts/compare-frames.js';
import { lockedPackages, tooNew } from '../scripts/check-package-age.js';
import { workflowProblems } from '../scripts/check-workflows.js';
import { releaseNotes } from '../scripts/release-notes.js';

const SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';

describe('workflow gate', () => {
  it('passes a pinned workflow with permissions and timeouts', () => {
    const ok = `permissions: {contents: read}\njobs:\n  a:\n    timeout-minutes: 5\n    steps:\n      - uses: actions/checkout@${SHA} # v6\n      - uses: ./local\n`;
    assert.deepEqual(workflowProblems(ok, 'ok.yml'), []);
  });

  it('names a tag pin, a missing timeout, and missing permissions, with their lines', () => {
    const bad = 'jobs:\n  a:\n    steps:\n      - uses: actions/checkout@v6.1.0\n';
    assert.deepEqual(workflowProblems(bad, 'bad.yml'), [
      'bad.yml: no top-level permissions',
      'bad.yml:2: job a has no timeout-minutes',
      'bad.yml:4: actions/checkout@v6.1.0 is not pinned to a full commit SHA',
    ]);
  });
});

describe('cool-off gate', () => {
  it('reads every installed package from the lockfile, nested ones included', () => {
    const lock = {
      packages: {
        '': { version: '0.1.0' },
        'node_modules/a': { version: '1.0.0' },
        'node_modules/a/node_modules/@s/b': { version: '2.0.0' },
        'node_modules/linked': { link: true },
      },
    };
    assert.deepEqual(lockedPackages(lock), [
      { name: '@s/b', version: '2.0.0' },
      { name: 'a', version: '1.0.0' },
    ]);
  });

  it('flags a package inside the cool-off unless it is first-party', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    const published = [
      { pkg: { name: 'old', version: '1.0.0' }, time: '2026-11-01T00:00:00Z' },
      { pkg: { name: 'new', version: '1.0.0' }, time: '2026-11-25T00:00:00Z' },
      { pkg: { name: 'ours', version: '1.0.0' }, time: '2026-11-30T00:00:00Z' },
    ];
    assert.deepEqual(tooNew(published, 14, now, ['ours']), [
      'new@1.0.0 was published 2026-11-25T00:00:00Z',
    ]);
  });
});

describe('release notes', () => {
  const changelog = '# Changelog\n\n## 0.2.0 (2026-12-20)\n\n- two\n\n## 0.1.0\n\n- one\n';
  it('extracts one version’s section', () => {
    assert.equal(releaseNotes(changelog, '0.2.0'), '- two');
    assert.equal(releaseNotes(changelog, '0.1.0'), '- one');
  });
  it('has nothing for a version without notes', () => {
    assert.equal(releaseNotes(changelog, '0.3.0'), undefined);
    assert.equal(releaseNotes(changelog, '0.1'), undefined);
  });
});

describe('frame comparison', () => {
  it('fails, rather than passing with no frames, when the videos cannot be decoded', async () => {
    // Stand-ins: ffprobe reads a size, and ffmpeg fails before writing a frame.
    const bin = mkdtempSync(join(tmpdir(), 'vidtk-compare-'));
    writeFileSync(join(bin, 'ffprobe'), '#!/bin/sh\necho 4,2\n', { mode: 0o755 });
    writeFileSync(join(bin, 'ffmpeg'), '#!/bin/sh\nexit 1\n', { mode: 0o755 });
    const path = process.env.PATH;
    process.env.PATH = `${bin}${delimiter}${path ?? ''}`;
    try {
      await assert.rejects(compare('a.mp4', 'b.mp4'), /could not decode [ab]\.mp4/);
    } finally {
      process.env.PATH = path;
    }
  });
});
