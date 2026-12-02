/**
 * `vidtk publish` and `vidtk check` against a fake `gh` on PATH, which keeps releases,
 * comments, and attachments in a state file and records every call
 * (tests/fixtures/fake-gh/). Attachments are downloaded through a stand-in that serves
 * the fake's recorded bytes. Ported from Metabrowser's tests/test_demo_video.py (#1012).
 */

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { describe, it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { type PublishSettings, resolveSettings } from '../src/core/settings.js';
import { checkDemos } from '../src/publish/check.js';
import { parseDeclaration } from '../src/publish/declaration.js';
import type { Download } from '../src/publish/download.js';
import { ghRunner } from '../src/publish/gh.js';
import { publishDemo, type PublishRequest } from '../src/publish/publish.js';
import { readmeProblems } from '../src/publish/readme.js';

const FAKE = join(PACKAGE_ROOT, 'tests', 'fixtures', 'fake-gh');
const README = '# Demo\n\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n';
const DECLARATION = 'docs/demos/demo.yaml';

interface Release {
  isDraft?: boolean;
  isImmutable?: boolean;
  assets?: Record<string, unknown>[];
}
interface State {
  version?: string;
  releases?: Record<string, Release>;
  corrupt?: boolean;
  attachmentType?: string;
  attachments?: Record<string, { name: string; size: number; sha256: string; contentType: string }>;
  comments?: Record<string, { issue: number; body: string }>;
}

/** A Git repository with a README, deliveries in out/, and a fake gh with `state`. */
function project(state: State, options: { take?: string; gifBytes?: number } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'vidtk-publish-test-'));
  spawnSync('git', ['init', '-q', root]);
  writeFileSync(join(root, 'README.md'), README);
  deliveries(root, options);
  const statePath = join(root, 'gh-state.json');
  writeFileSync(statePath, JSON.stringify(state));
  const env = {
    ...process.env,
    PATH: `${FAKE}${delimiter}${process.env.PATH ?? ''}`,
    FAKE_GH_STATE: statePath,
  };
  const read = (): Required<State> =>
    JSON.parse(readFileSync(statePath, 'utf8')) as Required<State>;
  /** Serves what the fake gh attached, as GitHub's attachment host would. */
  const download: Download = (url) => {
    const id = url.split('/').at(-1)!;
    const found = read().attachments[id];
    return Promise.resolve(
      found === undefined
        ? { status: 404, contentType: 'text/html', size: 9, sha256: '0'.repeat(64) }
        : { status: 200, ...found },
    );
  };
  return {
    root,
    deps: { gh: ghRunner(env), download },
    state: read,
    calls: (): string[] =>
      existsSync(join(root, 'gh-calls.log'))
        ? readFileSync(join(root, 'gh-calls.log'), 'utf8').trim().split('\n')
        : [],
    file: (path: string): string => readFileSync(join(root, path), 'utf8'),
    has: (path: string): boolean => existsSync(join(root, path)),
  };
}

function deliveries(root: string, options: { take?: string; gifBytes?: number } = {}): void {
  const args = [join(root, 'out'), 'demo', '--take', options.take ?? 'take-1'];
  if (options.gifBytes !== undefined) {
    args.push('--gif-bytes', String(options.gifBytes));
  }
  const made = spawnSync(join(FAKE, 'fake-deliveries'), args);
  assert.equal(made.status, 0, String(made.stderr));
}

function settings(overrides: Record<string, unknown> = {}): PublishSettings {
  return resolveSettings({
    publish: { repo: 'owner/demo', ...overrides },
  }).settings.publish;
}

function request(
  root: string,
  release: string | null,
  overrides: Record<string, unknown> = {},
): PublishRequest {
  return {
    root,
    outDir: join(root, 'out'),
    stem: 'demo',
    title: 'demo: a first look',
    settings: settings(overrides),
    gifBudget: 5 * 1024 ** 2,
    release,
  };
}

const released = (assets: Record<string, unknown>[] = []): Release => ({
  isDraft: false,
  isImmutable: false,
  assets,
});
const ALL = ['demo.png', 'demo.webp', 'demo.gif', 'demo.mp4'];

describe('publish to a release', () => {
  it('uploads every file once, reads them back, then writes the declaration and README', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    const result = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.deepEqual(
      result.assets.map((a) => [a.name, a.action]),
      ALL.map((name) => [name, 'uploaded']),
    );
    assert.deepEqual(p.calls(), [
      'gh release view v1.0.0 --repo owner/demo --json tagName,isDraft,isImmutable,assets',
      'gh release upload v1.0.0 …/demo.png …/demo.webp …/demo.gif …/demo.mp4 --repo owner/demo',
      'gh release view v1.0.0 --repo owner/demo --json tagName,isDraft,isImmutable,assets',
    ]);
    const declaration = parseDeclaration(p.file(DECLARATION), DECLARATION);
    assert.equal(declaration.host, 'release');
    assert.deepEqual(readmeProblems(p.file('README.md'), declaration, DECLARATION), []);
    assert.deepEqual(result.readme, { path: 'README.md', status: 'updated' });
    assert.deepEqual(result.declaration, { path: DECLARATION, status: 'written' });
  });

  it('uploads nothing when the release already holds the same bytes', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    const again = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.ok(again.assets.every((a) => a.action === 'present'));
    assert.equal(p.calls().filter((c) => c.startsWith('gh release upload')).length, 1);
    assert.deepEqual(again.declaration, { path: DECLARATION, status: 'unchanged' });
    assert.equal(again.readme?.status, 'unchanged');
  });

  it('uploads only what is missing', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    const state = p.state();
    const assets = state.releases['v1.0.0']!.assets!;
    state.releases['v1.0.0']!.assets = assets.filter((a) => a.name === 'demo.webp');
    writeFileSync(join(p.root, 'gh-state.json'), JSON.stringify(state));
    const result = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.deepEqual(
      result.assets.filter((a) => a.action === 'uploaded').map((a) => a.name),
      ['demo.png', 'demo.gif', 'demo.mp4'],
    );
  });

  it('never passes --clobber, and refuses an asset of the same name with other bytes', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    deliveries(p.root, { take: 'take-2' });
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /v1\.0\.0 already holds demo\.png with other bytes.*gh release delete-asset v1\.0\.0 demo\.png --repo owner\/demo/,
    );
    assert.ok(p.calls().every((call) => !call.includes('--clobber')));
    assert.equal(p.calls().filter((c) => c.startsWith('gh release upload')).length, 1);
  });

  it('refuses an upload that did not finish, and a missing release, before uploading', async () => {
    const starter = { name: 'demo.webp', size: 1, digest: null, state: 'starter' };
    const p = project({ releases: { 'v1.0.0': released([starter]) } });
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /from an upload that did not finish \(state starter\)/,
    );
    await assert.rejects(publishDemo(request(p.root, 'v2.0.0'), p.deps), /release not found/);
    assert.ok(!p.calls().some((c) => c.startsWith('gh release upload')));
    assert.ok(!p.has(DECLARATION));
  });

  it('attaches to a draft but declares nothing, since its assets are not public', async () => {
    const p = project({ releases: { 'v1.0.0': { isDraft: true, assets: [] } } });
    const result = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.equal(result.draft, true);
    assert.equal(result.declaration, null);
    assert.ok(!p.has(DECLARATION));
    assert.equal(p.file('README.md'), README);
    // Once the release is published, publishing again uploads nothing and declares it.
    const state = p.state();
    state.releases['v1.0.0']!.isDraft = false;
    writeFileSync(join(p.root, 'gh-state.json'), JSON.stringify(state));
    const after = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.ok(after.assets.every((a) => a.action === 'present'));
    assert.ok(p.has(DECLARATION));
  });

  it('refuses a published immutable release that lacks a file', async () => {
    const p = project({ releases: { 'v1.0.0': { isImmutable: true, assets: [] } } });
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /published and immutable.*draft/,
    );
    assert.ok(!p.calls().some((c) => c.startsWith('gh release upload')));
  });

  it('refuses an upload GitHub recorded with other bytes, and writes nothing', async () => {
    const p = project({ releases: { 'v1.0.0': released() }, corrupt: true });
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /after the upload, v1\.0\.0 does not hold the files: demo\.png has digest sha256:/,
    );
    assert.ok(!p.has(DECLARATION));
    assert.equal(p.file('README.md'), README);
  });

  it('shows the still in the <img> and leaves the GIF behind when the GIF is over budget', async () => {
    const p = project({ releases: { 'v1.0.0': released() } }, { gifBytes: 3000 });
    const result = await publishDemo({ ...request(p.root, 'v1.0.0'), gifBudget: 2000 }, p.deps);
    assert.equal(result.fallback.role, 'still');
    assert.match(result.fallback.reason, /over its 2 KB budget/);
    assert.deepEqual(
      result.assets.map((a) => a.name),
      ['demo.png', 'demo.webp', 'demo.mp4'],
    );
    const declaration = parseDeclaration(p.file(DECLARATION), DECLARATION);
    assert.equal(declaration.fallback, 'still');
    assert.match(p.file('README.md'), /<img src="[^"]*\/demo\.png"/);
  });

  it('prints the embed for the author to place when the README has no markers', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    writeFileSync(join(p.root, 'README.md'), '# Demo\n');
    const result = await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    assert.equal(result.readme?.status, 'no-markers');
    assert.equal(p.file('README.md'), '# Demo\n');
    assert.ok(p.has(DECLARATION));
    const declaration = parseDeclaration(p.file(DECLARATION), DECLARATION);
    assert.deepEqual(readmeProblems(`# Demo\n\n${result.embed}\n`, declaration, DECLARATION), []);
  });

  const refusals: [string, (root: string) => PublishRequest, RegExp][] = [
    ['no release tag', (root) => request(root, null), /needs --release <tag>/],
    ['a tag a URL cannot hold', (root) => request(root, 'a/b'), /takes a tag/],
    ['no alt text', (root) => ({ ...request(root, 'v1.0.0'), title: '' }), /needs alt text/],
    [
      'a GIF fallback with no GIF',
      (root) => ({ ...request(root, 'v1.0.0', { fallback: 'gif' }), stem: 'other' }),
      /publish\.fallback is gif, but .*other\.gif does not exist/,
    ],
    [
      'a name an asset cannot have',
      (root) => ({ ...request(root, 'v1.0.0'), stem: 'my demo' }),
      /cannot name a release asset/,
    ],
  ];
  for (const [what, make, message] of refusals) {
    it(`refuses ${what} before calling gh`, async () => {
      const p = project({ releases: { 'v1.0.0': released() } });
      await assert.rejects(publishDemo(make(p.root), p.deps), message);
      assert.deepEqual(p.calls(), []);
    });
  }

  it('refuses a file of the wrong kind, or not the one its receipt records', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    writeFileSync(join(p.root, 'out', 'demo.webp'), readFileSync(join(p.root, 'out', 'demo.gif')));
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /is not the animated WebP/,
    );
    deliveries(p.root);
    writeFileSync(
      join(p.root, 'out', 'demo.mp4'),
      Buffer.from('\x00\x00\x00\x18ftypisom!', 'latin1'),
    );
    await assert.rejects(
      publishDemo(request(p.root, 'v1.0.0'), p.deps),
      /demo\.mp4 is not the file its receipt records/,
    );
    deliveries(p.root);
    writeFileSync(join(p.root, 'out', 'demo.png.json'), '{}');
    await assert.rejects(publishDemo(request(p.root, 'v1.0.0'), p.deps), /has no vidtk receipt/);
    assert.deepEqual(p.calls(), []);
  });
});

describe('publish to attachments', () => {
  const attach = (root: string, overrides: Record<string, unknown> = {}): PublishRequest =>
    request(root, null, { host: 'attachments', issue: 12, ...overrides });

  it('refuses a gh older than 2.99, naming the upgrade', async () => {
    const p = project({ version: '2.98.0' });
    await assert.rejects(
      publishDemo(attach(p.root), p.deps),
      /needs gh 2\.99\.0 or later.*found gh 2\.98\.0\. Upgrade gh/,
    );
    assert.deepEqual(p.calls(), ['gh --version']);
  });

  it('needs an issue, and takes no release', async () => {
    const p = project({});
    await assert.rejects(publishDemo(attach(p.root, { issue: null }), p.deps), /needs --issue/);
    await assert.rejects(
      publishDemo({ ...attach(p.root), release: 'v1.0.0' }, p.deps),
      /--release is for --host release/,
    );
    assert.deepEqual(p.calls(), []);
  });

  it('attaches every file in one comment, reads each back, and declares their URLs', async () => {
    const p = project({});
    const result = await publishDemo(attach(p.root), p.deps);
    assert.deepEqual(p.calls(), [
      'gh --version',
      'gh issue comment 12 --repo owner/demo --body-file …/comment.md --attach ./demo.png --attach ./demo.webp --attach ./demo.gif --attach ./demo.mp4',
      'gh api repos/owner/demo/issues/comments/1000',
    ]);
    const declaration = parseDeclaration(p.file(DECLARATION), DECLARATION);
    assert.equal(declaration.host, 'attachments');
    assert.ok(result.assets.every((a) => a.url.startsWith('https://github.com/user-attachments/')));
    assert.deepEqual(readmeProblems(p.file('README.md'), declaration, DECLARATION), []);
    const report = await checkDemos(
      { root: p.root, settings: settings(), paths: null, online: true },
      p.deps,
    );
    assert.deepEqual(report.problems, []);
  });

  it('reuses what the declaration already names with the same bytes', async () => {
    const p = project({});
    await publishDemo(attach(p.root), p.deps);
    const again = await publishDemo(attach(p.root), p.deps);
    assert.ok(again.assets.every((a) => a.action === 'reused'));
    assert.equal(p.calls().filter((c) => c.startsWith('gh issue comment')).length, 1);
    deliveries(p.root, { take: 'take-2' });
    const third = await publishDemo(attach(p.root), p.deps);
    assert.ok(third.assets.every((a) => a.action === 'uploaded'));
  });

  it('refuses attachments served without an image type, which PyPI cannot show', async () => {
    const p = project({ attachmentType: 'application/octet-stream' });
    await assert.rejects(
      publishDemo(attach(p.root), p.deps),
      /demo\.png .* is served as application\/octet-stream, not image\/\*/,
    );
    assert.ok(!p.has(DECLARATION));
  });

  it('refuses an image larger than GitHub attaches, before uploading', async () => {
    const p = project({}, { gifBytes: 10 * 1024 * 1024 + 1 });
    await assert.rejects(
      publishDemo({ ...attach(p.root, { fallback: 'gif' }), gifBudget: null }, p.deps),
      /demo\.gif is 10485773 bytes, over the 10485760 \(10 MiB\) GitHub takes/,
    );
    assert.deepEqual(p.calls(), []);
  });
});

describe('check', () => {
  const check = (root: string, online: boolean, deps: ReturnType<typeof project>['deps']) =>
    checkDemos({ root, settings: settings(), paths: null, online }, deps);

  it('passes with no declaration and no block, and finds a block without a declaration', async () => {
    const p = project({});
    writeFileSync(join(p.root, 'README.md'), '# Demo\n');
    assert.deepEqual(await check(p.root, false, p.deps), {
      ok: true,
      online: false,
      declarations: [],
      problems: [],
    });
    writeFileSync(join(p.root, 'README.md'), README);
    const { problems } = await check(p.root, false, p.deps);
    assert.match(problems.join('\n'), /has a <!-- vidtk:demo --> block, but no declaration/);
  });

  it('passes offline and online on what publish wrote, without the network offline', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    const before = p.calls().length;
    assert.deepEqual((await check(p.root, false, p.deps)).problems, []);
    assert.equal(p.calls().length, before);
    const online = await check(p.root, true, p.deps);
    assert.deepEqual(online, { ok: true, online: true, declarations: [DECLARATION], problems: [] });
  });

  it('names each asset the release does not hold as declared, and a draft', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    const state = p.state();
    const release = state.releases['v1.0.0']!;
    release.isDraft = true;
    release.assets = release.assets!.flatMap((a) =>
      a.name === 'demo.mp4'
        ? []
        : a.name === 'demo.png'
          ? [{ ...a, state: 'starter' }]
          : a.name === 'demo.gif'
            ? [{ ...a, digest: 'sha256:0' }]
            : [a],
    );
    writeFileSync(join(p.root, 'gh-state.json'), JSON.stringify(state));
    const { problems } = await check(p.root, true, p.deps);
    const text = problems.join('\n');
    for (const expected of [
      /v1\.0\.0 is a draft, so its assets are not public/,
      /demo\.png is starter, not uploaded/,
      /demo\.gif has digest sha256:0/,
      /demo\.mp4 is not attached/,
    ]) {
      assert.match(text, expected);
    }
  });

  it('fails on demo media tracked by Git, and on a malformed declaration', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    spawnSync('git', ['-C', p.root, 'add', 'out/demo.webp']);
    assert.match(
      (await check(p.root, false, p.deps)).problems.join('\n'),
      /out\/demo\.webp is tracked by Git/,
    );
    writeFileSync(join(p.root, DECLARATION), 'host: release\n');
    const { problems, declarations } = await check(p.root, false, p.deps);
    assert.deepEqual(declarations, []);
    assert.match(problems.join('\n'), /docs\/demos\/demo\.yaml is not a vidtk declaration/);
  });

  it('reports a missing release as a failed check, not a crash', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0'), p.deps);
    writeFileSync(join(p.root, 'gh-state.json'), JSON.stringify({ releases: {} }));
    const { problems } = await check(p.root, true, p.deps);
    assert.match(problems.join('\n'), /release not found/);
  });

  it('checks named declarations only, wherever they are', async () => {
    const p = project({ releases: { 'v1.0.0': released() } });
    await publishDemo(request(p.root, 'v1.0.0', { declaration: 'media/{name}.yml' }), p.deps);
    const found = await check(p.root, false, p.deps);
    assert.match(found.problems.join('\n'), /no declaration \(docs\/demos\/\{name\}\.yaml\)/);
    const named = await checkDemos(
      { root: p.root, settings: settings(), paths: ['media/demo.yml'], online: false },
      p.deps,
    );
    assert.deepEqual(named.problems, []);
  });
});
