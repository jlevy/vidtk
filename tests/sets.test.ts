/**
 * The delivery-set engine without the command line: `prepare` names, places, and plans;
 * `checkRemote` judges a host all or none; `checkSets` holds a repository to its
 * declarations; `referenced` picks the sets to prune; `embed` writes only into a block.
 * Hosts are fakes of the `Download` seam, so nothing here touches a network.
 */

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'vitest';
import { DEFAULTS, type PublishSettings } from '../src/core/settings.js';
import { guideTopics, renderGuide } from '../src/core/guide.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { checkSets } from '../src/publish/check.js';
import { CliError } from '../src/core/errors.js';
import {
  type Download,
  type Downloaded,
  download,
  DownloadError,
} from '../src/publish/download.js';
import { describeFile } from '../src/publish/files.js';
import { embedSet } from '../src/publish/embed.js';
import {
  type Manifest,
  manifestText,
  parseSetFile,
  parseUrlPairs,
  type Role,
  setMembers,
} from '../src/publish/manifest.js';
import { githubLocation, type PrepareRequest, prepareSet } from '../src/publish/prepare.js';
import {
  declaredUrls,
  referencedSets,
  setsInDirectory,
  setsInListing,
  unreferencedSets,
} from '../src/publish/referenced.js';
import { checkRemote } from '../src/publish/remote.js';
import { gitInit } from './harness/git.js';

const FAKE_DELIVERIES = join(import.meta.dirname, 'fixtures', 'publish', 'fake-deliveries.mjs');
const BASE = 'https://host.example/demos/';
const README = '# Demo\n\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n';

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'vidtk-sets-'));
  gitInit(root);
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

const settings = (changes: Partial<PublishSettings> = {}): PublishSettings => ({
  ...DEFAULTS.publish,
  ...changes,
});

function deliver(take = 'take-1', extra: string[] = []): void {
  execFileSync(process.execPath, [
    FAKE_DELIVERIES,
    join(root, 'out'),
    'demo',
    '--take',
    take,
    ...extra,
  ]);
}

function request(changes: Partial<PrepareRequest> = {}): PrepareRequest {
  return {
    outDir: join(root, 'out'),
    stem: 'demo',
    settings: settings(),
    gifBudget: 5_000_000,
    location: null,
    scenario: 'demo.yaml',
    shown: (path) => relative(root, path),
    ...changes,
  };
}

/** A host serving `files` by name under BASE, each with `type`; anything else is a 404. */
function host(files: Map<string, Buffer>, type = 'application/octet-stream'): Download {
  return (url, maxBytes) => {
    const bytes = files.get(url.slice(BASE.length));
    if (bytes === undefined || !url.startsWith(BASE)) {
      return Promise.resolve<Downloaded>({
        status: 404,
        contentType: 'text/plain',
        size: 9,
        sha256: '',
        redirectedTo: null,
      });
    }
    const kept = bytes.subarray(0, maxBytes);
    return Promise.resolve<Downloaded>({
      status: 200,
      contentType: type,
      size: kept.length,
      sha256: createHash('sha256').update(kept).digest('hex'),
      redirectedTo: null,
    });
  };
}

/** Every file of a prepared set, as an upload would send them. */
function uploaded(manifest: Manifest): Map<string, Buffer> {
  const dir = join(root, 'out', 'sets');
  const names = [
    ...setMembers(manifest.assets).map(([, asset]) => asset.name),
    `demo-${manifest.set}.json`,
  ];
  return new Map(names.map((name) => [name, readFileSync(join(dir, name))]));
}

const prepared = (changes: Partial<PrepareRequest> = {}): Manifest => {
  const result = prepareSet(request(changes));
  return parseSetFile(readFileSync(join(root, result.manifest), 'utf8'), result.manifest).manifest;
};

describe('prepare', () => {
  it('names every member and the manifest by the set id, and is a no-op the second time', () => {
    deliver();
    const first = prepareSet(request());
    assert.match(first.set, /^[0-9a-f]{12}$/);
    assert.deepEqual(
      first.members.map((m) => [m.role, m.name, m.action]),
      [
        ['webp', `demo-${first.set}.webp`, 'written'],
        ['gif', `demo-${first.set}.gif`, 'written'],
        ['still', `demo-${first.set}.png`, 'written'],
        ['video', `demo-${first.set}.mp4`, 'written'],
        ['manifest', `demo-${first.set}.json`, 'written'],
      ],
    );
    const again = prepareSet(request());
    assert.equal(again.set, first.set);
    assert.ok(again.members.every((m) => m.action === 'unchanged'));
    deliver('take-2');
    assert.notEqual(prepareSet(request()).set, first.set);
  });

  it('takes a GUI make’s deliveries, whose receipts are a GUI render’s', () => {
    deliver('take-1', ['--kind', 'vidtk.gui-render']);
    const result = prepareSet(request());
    assert.deepEqual(
      result.members.map((m) => m.role),
      ['webp', 'gif', 'still', 'video', 'manifest'],
    );
  });

  it('keeps the set id length a setting', () => {
    deliver();
    assert.match(
      prepareSet(request({ settings: settings({ set_id_length: 20 }) })).set,
      /^[0-9a-f]{20}$/,
    );
  });

  it('leaves out an over-budget GIF and shows the still', () => {
    deliver('take-1', ['--gif-bytes', '5000']);
    const result = prepareSet(request({ gifBudget: 1000 }));
    assert.deepEqual(
      result.members.map((m) => m.role),
      ['webp', 'still', 'video', 'manifest'],
    );
    assert.equal(result.fallback.role, 'still');
    assert.match(result.fallback.reason, /^the GIF is /);
  });

  it('refuses a name that cannot name files, and a file that is not the delivered one', () => {
    deliver();
    assert.throws(
      () => prepareSet(request({ settings: settings({ name: '../x' }) })),
      /cannot name/,
    );
    writeFileSync(join(root, 'out', 'demo.webp'), 'not the take');
    assert.throws(() => prepareSet(request()), /receipt|WebP/);
  });

  it('keeps the cause of each refusal, and passes on what it cannot explain', () => {
    deliver();
    const out = join(root, 'out');
    const refusal = (path: string): CliError => {
      try {
        describeFile('gif', path, 'demo.gif', 'out/demo.gif');
      } catch (error) {
        assert.ok(error instanceof CliError, String(error));
        return error;
      }
      assert.fail(`${path} was not refused`);
    };
    const missing = refusal(join(out, 'nope.gif'));
    assert.match(missing.message, /does not exist: make it with/);
    assert.equal((missing.cause as NodeJS.ErrnoException).code, 'ENOENT');
    rmSync(join(out, 'demo.gif.json'));
    const unreceipted = refusal(join(out, 'demo.gif'));
    assert.match(unreceipted.message, /has no vidtk receipt/);
    assert.equal((unreceipted.cause as NodeJS.ErrnoException).code, 'ENOENT');
    writeFileSync(join(out, 'demo.gif.json'), '{');
    const garbled = refusal(join(out, 'demo.gif'));
    assert.match(garbled.message, /has a receipt vidtk did not write/);
    assert.ok(garbled.cause instanceof SyntaxError);
    // A directory where the file should be is not a file vidtk can explain: it propagates.
    mkdirSync(join(out, 'dir.gif'));
    assert.throws(
      () => describeFile('gif', join(out, 'dir.gif'), 'demo.gif', 'out/dir.gif'),
      (error: NodeJS.ErrnoException) => !(error instanceof CliError) && error.code === 'EISDIR',
    );
  });

  it('prints gh steps for a GitHub release and leaves other hosts’ to the caller', () => {
    deliver();
    const github = githubLocation('https://github.com/o/r/releases/tag/demos');
    assert.deepEqual(github, {
      baseUrl: 'https://github.com/o/r/releases/download/demos/',
      release: 'demos',
      github: { repo: 'o/r', tag: 'demos' },
    });
    assert.equal(githubLocation('https://example.com/demos/'), null);
    const steps = prepareSet(request({ location: github })).next;
    assert.deepEqual(
      steps.map((s) => s.step),
      ['upload', 'check-and-embed', 'commit', 'list-unreferenced', 'prune'],
    );
    assert.match(
      steps[0]!.command!,
      /^gh release upload demos out\/sets\/demo-\w+\.webp .* --repo o\/r$/,
    );
    assert.ok(!steps[0]!.command!.includes('--clobber'));
    assert.match(steps[4]!.command!, /^gh release delete-asset demos <name> --repo o\/r --yes$/);
    const generic = prepareSet(
      request({ location: { baseUrl: BASE, release: null, github: null } }),
    ).next;
    assert.equal(generic[0]!.command, null);
    assert.equal(generic[4]!.command, null);
    assert.match(
      generic[1]!.command!,
      /^vidtk check https:\/\/host\.example\/demos\/ --manifest .* && vidtk embed /,
    );
  });
});

describe('checkRemote', () => {
  it('passes a host holding the whole set, and says what a PyPI page would refuse', async () => {
    deliver();
    const manifest = prepared();
    const result = await checkRemote('demo', manifest, BASE, {
      download: host(uploaded(manifest)),
      timeoutMs: 1000,
    });
    assert.equal(result.verdict, 'complete');
    assert.deepEqual(result.problems, []);
    assert.equal(result.notes.length, 1);
    const typed = await checkRemote('demo', manifest, BASE, {
      download: host(uploaded(manifest), 'image/webp'),
      timeoutMs: 1000,
    });
    assert.deepEqual(typed.notes, []);
  });

  it('judges a set all or none: absent, partial, or mismatched', async () => {
    deliver();
    const manifest = prepared();
    const judge = async (files: Map<string, Buffer>) =>
      checkRemote('demo', manifest, BASE, { download: host(files), timeoutMs: 1000 });
    assert.equal((await judge(new Map())).verdict, 'absent');
    const some = uploaded(manifest);
    some.delete(`demo-${manifest.set}.json`);
    const partial = await judge(some);
    assert.equal(partial.verdict, 'partial');
    assert.match(partial.problems[0]!, /holds 4 of the set's 5 files/);
    const longer = uploaded(manifest);
    longer.set(
      manifest.assets.webp.name,
      Buffer.concat([longer.get(manifest.assets.webp.name)!, Buffer.from('x')]),
    );
    assert.match((await judge(longer)).problems[0]!, /is larger than \d+ bytes/);
    const shorter = uploaded(manifest);
    shorter.set(manifest.assets.webp.name, shorter.get(manifest.assets.webp.name)!.subarray(1));
    assert.match((await judge(shorter)).problems[0]!, /is \d+ bytes, not \d+/);
    const other = uploaded(manifest);
    const bytes = Buffer.from(other.get(manifest.assets.video.name)!);
    bytes.writeUInt8(bytes.readUInt8(bytes.length - 1) ^ 1, bytes.length - 1);
    other.set(manifest.assets.video.name, bytes);
    const mismatch = await judge(other);
    assert.equal(mismatch.verdict, 'mismatch');
    assert.match(mismatch.problems[0]!, /has sha256 \w+, not \w+/);
  });

  it('reports a host that does not answer, or answers something else', async () => {
    deliver();
    const manifest = prepared();
    const failing: Download = () => Promise.reject(new DownloadError('connection refused'));
    const down = await checkRemote('demo', manifest, BASE, { download: failing, timeoutMs: 1000 });
    assert.equal(down.verdict, 'unreachable', 'a host that cannot be read holds no wrong bytes');
    assert.match(down.problems[0]!, /cannot read .*: connection refused/);
    const forbidden: Download = () =>
      Promise.resolve({ status: 403, contentType: '', size: 0, sha256: '', redirectedTo: null });
    const refused = await checkRemote('demo', manifest, BASE, {
      download: forbidden,
      timeoutMs: 1000,
    });
    assert.equal(refused.verdict, 'unreachable');
    assert.match(refused.problems[0]!, /answered HTTP 403/);
    // Anything but a host that cannot be read is a fault, and is not turned into a verdict.
    const broken: Download = () => Promise.reject(new RangeError('a bug'));
    await assert.rejects(
      checkRemote('demo', manifest, BASE, { download: broken, timeoutMs: 1000 }),
      RangeError,
    );
  });

  it('says why a host could not be read, keeping the cause', async () => {
    const closed = createServer();
    await new Promise<void>((done) => closed.listen(0, '127.0.0.1', done));
    const { port } = closed.address() as AddressInfo;
    await new Promise((done) => closed.close(done));
    const refused = await download(`http://127.0.0.1:${port}/x`, 10, 5000).catch(
      (error: unknown) => error,
    );
    assert.ok(refused instanceof DownloadError, String(refused));
    assert.match(refused.message, /ECONNREFUSED/);
    assert.ok(refused.cause instanceof TypeError);

    const silent = createServer(() => {
      // never answers
    });
    await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
    try {
      const { port: quiet } = silent.address() as AddressInfo;
      const late = await download(`http://127.0.0.1:${quiet}/x`, 10, 200).catch(
        (error: unknown) => error,
      );
      assert.ok(late instanceof DownloadError, String(late));
      assert.equal(late.message, 'no answer within 0.2 s');
    } finally {
      silent.closeAllConnections();
      await new Promise((done) => silent.close(done));
    }
  });
});

describe('members served from their own URLs', () => {
  it('are read, declared, checked, and keep their set referenced', async () => {
    writeFileSync(join(root, 'README.md'), README);
    deliver();
    const manifest = prepared();
    const files = uploaded(manifest);
    // Opaque URLs, as GitHub names each attachment: no member's name is in its URL.
    const attached = new Map(
      setMembers(manifest.assets).map(([role], i) => [
        role,
        `https://github.com/user-attachments/assets/0000000${i}-opaque`,
      ]),
    );
    const byUrl = new Map(
      setMembers(manifest.assets).map(([role, asset]) => [
        attached.get(role)!,
        files.get(asset.name)!,
      ]),
    );
    const requested: string[] = [];
    const download: Download = (url, maxBytes) => {
      requested.push(url);
      const bytes = byUrl.get(url)?.subarray(0, maxBytes);
      return Promise.resolve<Downloaded>(
        bytes === undefined
          ? { status: 404, contentType: 'text/plain', size: 0, sha256: '', redirectedTo: null }
          : {
              status: 200,
              contentType: 'image/webp',
              size: bytes.length,
              sha256: createHash('sha256').update(bytes).digest('hex'),
              redirectedTo: null,
            },
      );
    };
    const given = (roles: Role[]) =>
      parseUrlPairs(roles.map((role) => `${role}=${attached.get(role)!}`));
    const all = given(['webp', 'gif', 'still', 'video']);
    const path = `out/sets/demo-${manifest.set}.json`;
    const named = { root, settings: settings(), sets: [path], baseUrl: null, remote: false };

    const checked = await checkSets({ ...named, urls: all }, { download });
    assert.deepEqual(checked.problems, []);
    assert.equal(checked.remote[0]!.verdict, 'complete');
    assert.equal(checked.remote[0]!.baseUrl, null);
    // With no base URL the manifest has no URL, so only the four members are read.
    assert.deepEqual(requested.sort(), [...attached.values()].sort());
    const partly = await checkSets({ ...named, urls: given(['webp', 'gif']) }, { download });
    assert.match(partly.problems[0]!, /has no URL for demo-\w+\.png, demo-\w+\.mp4: name where/);
    await assert.rejects(
      checkSets({ ...named, urls: parseUrlPairs(['other.webp=https://h/x']) }, { download }),
      /--url other\.webp names no member of out\/sets\/demo-\w+\.json/,
    );

    const embed = {
      root,
      settings: settings(),
      manifestText: manifestText(manifest),
      manifestShown: path,
      baseUrl: null,
      release: null,
      title: 'demo: a first look',
      write: true,
    };
    assert.throws(() => embedSet(embed), /have no URL: give the base URL the set is served from/);
    const embedded = embedSet({ ...embed, urls: all });
    assert.deepEqual(embedded.declaration, { path: 'docs/demos/demo.json', status: 'written' });
    const declared = parseSetFile(readFileSync(join(root, 'docs/demos/demo.json'), 'utf8'), 'd');
    assert.deepEqual(declared, {
      manifest,
      baseUrl: null,
      urls: Object.fromEntries(attached),
      release: null,
    });
    const committed = { ...named, sets: null };
    assert.deepEqual((await checkSets(committed, { download })).problems, []);
    const remote = await checkSets({ ...committed, remote: true }, { download });
    assert.equal(remote.remote[0]!.verdict, 'complete');

    const readme = readFileSync(join(root, 'README.md'), 'utf8');
    assert.deepEqual(referencedSets([readme]), [], 'no member name is in the README');
    const { urls, warnings } = declaredUrls(root, settings().declaration);
    assert.deepEqual(warnings, []);
    assert.deepEqual(
      referencedSets([readme], urls).map((ref) => [ref.key, ref.files.length]),
      [[`demo-${manifest.set}`, 4]],
    );
  });
});

describe('embed and the committed check', () => {
  it('writes the README block and the declaration, and check then passes offline', async () => {
    deliver();
    const manifest = prepared();
    writeFileSync(join(root, 'README.md'), README);
    const embedded = embedSet({
      root,
      settings: settings(),
      manifestText: manifestText(manifest),
      manifestShown: 'm.json',
      baseUrl: BASE,
      release: 'demos',
      title: 'demo: a first look',
      write: true,
    });
    assert.deepEqual(embedded.readme, { path: 'README.md', status: 'updated' });
    assert.deepEqual(embedded.declaration, { path: 'docs/demos/demo.json', status: 'written' });
    const declared = parseSetFile(readFileSync(join(root, 'docs/demos/demo.json'), 'utf8'), 'd');
    assert.deepEqual(declared, { manifest, baseUrl: BASE, urls: {}, release: 'demos' });
    const deps = { download: host(uploaded(manifest)) };
    const request = { root, settings: settings(), sets: null, baseUrl: null, remote: false };
    const offline = await checkSets(request, deps);
    assert.deepEqual(offline.problems, []);
    assert.deepEqual(offline.checked, ['docs/demos/demo.json']);
    assert.deepEqual(offline.remote, []);
    const online = await checkSets({ ...request, remote: true }, deps);
    assert.equal(online.remote[0]!.verdict, 'complete');
    const again = embedSet({
      root,
      settings: settings(),
      manifestText: manifestText(manifest),
      manifestShown: 'm.json',
      baseUrl: BASE,
      release: 'demos',
      title: 'demo: a first look',
      write: true,
    });
    assert.equal(again.readme!.status, 'unchanged');
    assert.equal(again.declaration!.status, 'unchanged');
  });

  it('refuses a README with no block, and an image with no alt text, writing nothing', () => {
    deliver();
    const manifest = prepared();
    writeFileSync(join(root, 'README.md'), '# Demo\n');
    const embed = (title: string) =>
      embedSet({
        root,
        settings: settings(),
        manifestText: manifestText(manifest),
        manifestShown: 'm.json',
        baseUrl: BASE,
        release: null,
        title,
        write: true,
      });
    assert.throws(() => embed('t'), /has no <!-- vidtk:demo --> … <!-- \/vidtk:demo --> block/);
    assert.throws(() => embed(' '), /alt text/);
    assert.throws(() => readFileSync(join(root, 'docs/demos/demo.json')));
  });

  it('fails a block with no declaration, a bare manifest, and a named manifest with no base', async () => {
    writeFileSync(join(root, 'README.md'), README);
    const deps = { download: host(new Map()) };
    const base = { root, settings: settings(), sets: null, baseUrl: null, remote: false };
    const orphan = await checkSets(base, deps);
    assert.match(orphan.problems.join('\n'), /has a <!-- vidtk:demo --> block, but no declaration/);
    deliver();
    const manifest = prepared();
    mkdirSync(join(root, 'docs/demos'), { recursive: true });
    writeFileSync(join(root, 'docs/demos/demo.json'), manifestText(manifest));
    const bare = await checkSets(base, deps);
    assert.match(bare.problems.join('\n'), /is a manifest, not a declaration/);
    const named = await checkSets({ ...base, sets: ['docs/demos/demo.json'] }, deps);
    assert.match(named.problems.join('\n'), /is a manifest with no base URL/);
    const missing = await checkSets({ ...base, sets: ['nope.json'] }, deps);
    assert.deepEqual(missing.problems, [
      'nope.json does not exist: name a manifest prepare wrote, or a declaration',
    ]);
    const none = await checkSets(
      { ...base, settings: settings({ declaration: 'docs/demos/fixed.json' }) },
      deps,
    );
    assert.equal(none.checked.length, 0);
  });
});

describe('referenced', () => {
  it('finds the sets a reader sees, and leaves those in comments and code', () => {
    const text = [
      '![a](https://h/x/demo-0123456789ab.webp) and demo-0123456789ab.mp4',
      '<!-- demo-aaaaaaaaaaaa.png -->',
      '```\nother-bbbbbbbbbbbb.gif\n```',
      'tool-cccccccccccc.json, not-a-set-123.png, demo-0123456789abcdef.png',
    ].join('\n');
    // A set id of any length a set can have, 8 to 64 digits, whatever publish.set_id_length is.
    assert.deepEqual(
      referencedSets([text]).map((r) => [r.key, r.files]),
      [
        ['demo-0123456789ab', ['demo-0123456789ab.mp4', 'demo-0123456789ab.webp']],
        ['demo-0123456789abcdef', ['demo-0123456789abcdef.png']],
        ['tool-cccccccccccc', ['tool-cccccccccccc.json']],
      ],
    );
  });

  it('lists the files of every known set the README does not name', () => {
    deliver();
    const one = prepared();
    deliver('take-2');
    const two = prepared();
    const known = setsInDirectory(join(root, 'out', 'sets'));
    assert.deepEqual(known.map((r) => r.set).sort(), [one.set, two.set].sort());
    const readme = `![d](${BASE}demo-${two.set}.webp)`;
    const prune = unreferencedSets(referencedSets([readme]), known);
    assert.deepEqual(
      prune.map((r) => r.set),
      [one.set],
    );
    assert.equal(prune[0]!.files.length, 5);
  });

  it('takes a set from a listing only when the listing holds it whole', () => {
    const listing = [
      'https://h/x/demo-0123456789ab.webp',
      'demo-0123456789ab.png',
      'demo-0123456789ab.mp4',
      'demo-0123456789ab.json',
      // A file that only looks like a set: another project's, with a manifest-shaped name.
      'other-bbbbbbbbbbbb.png',
      'other-bbbbbbbbbbbb.json',
      'lone-cccccccccccc.webp',
      'notes.txt',
      '',
    ].join('\n');
    const { sets, unconfirmed } = setsInListing(listing);
    assert.deepEqual(
      sets.map((r) => r.key),
      ['demo-0123456789ab'],
    );
    assert.deepEqual(
      unconfirmed.map((r) => r.key),
      ['lone-cccccccccccc', 'other-bbbbbbbbbbbb'],
    );
  });
});

describe('guides', () => {
  it('lists every topic with its title, and renders each with no placeholder left', () => {
    const topics = guideTopics();
    assert.ok(topics.length >= 2);
    for (const { topic, title } of topics) {
      assert.notEqual(title, '', topic);
      const { text } = renderGuide(topic);
      assert.ok(!text.includes('{{'), `${topic} keeps a placeholder`);
    }
    assert.throws(() => renderGuide('nope'), /no guide named nope; the guides are /);
  });

  it('ships every guide in the package', () => {
    // npm settings that only an install reads must not change what pack lists.
    const env = { ...process.env };
    for (const name of [
      'NPM_CONFIG_BEFORE',
      'NPM_CONFIG_MINIMUM_RELEASE_AGE',
      'NPM_CONFIG_FROZEN_LOCKFILE',
    ]) {
      Reflect.deleteProperty(env, name);
    }
    const packed = JSON.parse(
      execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
        cwd: PACKAGE_ROOT,
        env,
        encoding: 'utf8',
      }),
    ) as { files: { path: string }[] }[];
    const files = new Set(packed[0]!.files.map((f) => f.path));
    for (const { topic } of guideTopics()) {
      assert.ok(files.has(`docs/guide/${topic}.md`), topic);
    }
  });

  it('shows the embed vidtk embed writes', () => {
    const { text } = renderGuide('github');
    assert.match(text, /<picture><source media="\(prefers-reduced-motion: reduce\)"/);
    assert.ok(text.includes(`[${DEFAULTS.publish.link_text}](`));
  });
});
