import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { provenance, receiptRelative, sourceName, sourceState } from '../src/core/provenance.js';
import { gitEnvironment } from '../src/core/tools.js';

const git = (dir: string, ...args: string[]) =>
  spawnSync(
    'git',
    [
      '-C',
      dir,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@example.com',
      '-c',
      'commit.gpgsign=false',
      ...args,
    ],
    { encoding: 'utf8', env: gitEnvironment() },
  );

describe('provenance', () => {
  it('names outputs relative to the receipt, with forward slashes', () => {
    assert.equal(receiptRelative('/a/out/x.mp4.json', '/a/out/x.mp4'), 'x.mp4');
    assert.equal(receiptRelative('/a/out/x.mp4.json', '/a/casts/x.cast'), '../casts/x.cast');
  });

  it('names a file by its name alone when the only directory it shares with the receipt is the root', () => {
    assert.equal(receiptRelative('/tmp/out/x.mp4.json', '/home/alice/casts/x.cast'), 'x.cast');
    assert.equal(receiptRelative('/out/x.mp4.json', '/casts/x.cast'), 'x.cast');
    assert.equal(receiptRelative('/a/b/out/x.mp4.json', '/a/casts/x.cast'), '../../casts/x.cast');
  });

  it('names a source by its repository path, and by its file name outside a repository', () => {
    const repo = realpathSync(mkdtempSync(join(tmpdir(), 'vidtk-prov-')));
    mkdirSync(join(repo, 'demos'));
    const scenario = join(repo, 'demos', 'take.yaml');
    writeFileSync(scenario, 'steps: [{run: ls}]\n');
    assert.equal(sourceState(repo), null);
    assert.equal(sourceName(scenario, null), 'take.yaml');

    git(repo, 'init', '-q');
    git(repo, 'add', '.');
    git(repo, 'commit', '-q', '-m', 'x');
    const clean = sourceState(join(repo, 'demos'));
    assert.ok(clean !== null && /^[0-9a-f]{40}$/.test(clean.commit) && !clean.dirty);
    assert.equal(sourceName(scenario, clean), 'demos/take.yaml');

    writeFileSync(join(repo, 'new.txt'), 'x');
    assert.equal(sourceState(repo)?.dirty, true);

    const recorded = provenance(join(repo, 'out', 'take.receipt.json'), sourceState(repo), {
      sources: [scenario],
      outputs: [],
    });
    assert.deepEqual(Object.keys(recorded.sha256), ['demos/take.yaml']);
    assert.ok(!JSON.stringify(recorded).includes(repo), 'no absolute path');
  });
});
