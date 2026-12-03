import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join, resolve } from 'node:path';
import { describe, it, vi } from 'vitest';
import { parse } from 'yaml';
import { compare } from '../scripts/compare-frames.js';
import { lockedPackages, staleExemptions, tooNew } from '../scripts/check-package-age.js';
import { validationGroup, verifyProblems, workflowProblems } from '../scripts/check-workflows.js';
import {
  changelogProblems,
  assemble,
  fragmentProblems,
  readFragments,
  type Fragment,
} from '../scripts/changelog.js';
import { githubNotes, releaseNotes } from '../scripts/release-notes.js';
import {
  artifact,
  checksums,
  compareVersions,
  distTag,
  previousDistTag,
  tagVerified,
  verifyPublisher,
  githubRelease,
  plan,
  provenanceAvailable,
  publishArgs,
  registryState,
} from '../scripts/release.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';

const SHA = 'd23441a48e516b6c34aea4fa41551a30e30af803';

/** A validation workflow (ci.yml) that every rule accepts; each test breaks one thing. */
const VALID = `on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
cache-mode: none
concurrency:
  group: ${validationGroup('ci.yml')}
  cancel-in-progress: \${{ github.event_name == 'pull_request' }}
jobs:
  a:
    timeout-minutes: 5
    steps:
      - uses: actions/checkout@${SHA} # v6
        with:
          persist-credentials: false
      - uses: actions/setup-node@${SHA} # v7
        with:
          package-manager-cache: false
      - uses: ./local
      - run: npm run verify
`;

/** A publication workflow that every rule accepts. */
const RELEASE = `on:
  push:
    tags: ['v*']
permissions:
  contents: read
cache-mode: none
concurrency:
  group: release-yml-npm
  cancel-in-progress: false
  queue: max
jobs:
  publish:
    timeout-minutes: 5
    environment: npm
    permissions:
      contents: read
      id-token: write
    steps:
      - run: npm publish
`;

const ci = (source: string): string[] => workflowProblems(source, 'ci.yml');

describe('workflow gate', () => {
  it('passes a validation workflow and a release workflow that keep every rule', () => {
    assert.deepEqual(ci(VALID), []);
    assert.deepEqual(workflowProblems(RELEASE, 'release.yml'), []);
  });

  it('names a tag pin, a missing timeout, and missing permissions, with their lines', () => {
    const bad = VALID.replace(`actions/checkout@${SHA}`, 'actions/checkout@v6.1.0')
      .replace('    timeout-minutes: 5\n', '')
      .replace('permissions:\n  contents: read\n', '');
    assert.deepEqual(ci(bad), [
      'ci.yml: no top-level permissions',
      'ci.yml:10: job a has no numeric timeout-minutes',
      'ci.yml:12: actions/checkout@v6.1.0 is not pinned to a full commit SHA',
    ]);
  });

  it('refuses a write permission at workflow scope, and on a job pull requests run', () => {
    assert.match(
      ci(VALID.replace('  contents: read\n', '  contents: write\n')).join(),
      /contents: write at workflow scope/,
    );
    const job = VALID.replace(
      '    timeout-minutes: 5\n',
      '    timeout-minutes: 5\n    permissions:\n      contents: write\n',
    );
    assert.match(ci(job).join(), /grants contents: write in a workflow pull requests run/);
  });

  it('refuses id-token: write on a job with no protected environment', () => {
    const open = RELEASE.replace('    environment: npm\n', '');
    assert.match(
      workflowProblems(open, 'release.yml').join(),
      /id-token: write without a protected environment/,
    );
  });

  it('refuses any Actions cache', () => {
    assert.match(
      ci(VALID.replace('cache-mode: none\n', '')).join(),
      /no top-level cache-mode: none/,
    );
    assert.match(
      ci(VALID.replace('package-manager-cache: false', 'node-version: 24')).join(),
      /setup-node without package-manager-cache: false/,
    );
    assert.match(
      ci(
        VALID.replace('package-manager-cache: false', 'package-manager-cache: ${{ true }}'),
      ).join(),
      /setup-node without/,
    );
    assert.match(
      ci(VALID.replace('      - uses: ./local\n', `      - uses: actions/cache@${SHA}\n`)).join(),
      /vidtk restores and saves no Actions cache/,
    );
    assert.match(
      ci(
        VALID.replace(
          '    timeout-minutes: 5\n',
          '    timeout-minutes: 5\n    cache-mode: write\n',
        ),
      ).join(),
      /sets cache-mode: write/,
    );
  });

  it('refuses a checkout that keeps its credentials', () => {
    assert.match(
      ci(VALID.replace('persist-credentials: false', 'fetch-depth: 0')).join(),
      /checkout without persist-credentials: false/,
    );
  });

  it('keys a validation workflow by pull request or run, in its own namespace', () => {
    const named = VALID.replace(/group: .*\n/, 'group: ${{ github.workflow }}-${{ github.ref }}\n');
    assert.match(ci(named).join(), /concurrency group must be ci-yml-validation-/);
    const always = VALID.replace(/cancel-in-progress: .*\n/, 'cancel-in-progress: true\n');
    assert.match(ci(always).join(), /cancels exactly when the group does/);
  });

  it('never lets a release cancel or replace a pending run', () => {
    const release = (source: string): string => workflowProblems(source, 'release.yml').join();
    assert.match(release(RELEASE.replace('  queue: max\n', '')), /queue: max/);
    assert.match(
      release(RELEASE.replace('cancel-in-progress: false', 'cancel-in-progress: true')),
      /never cancels/,
    );
    assert.match(
      release(RELEASE.replace('group: release-yml-npm', 'group: npm')),
      /outside the namespace release-yml-/,
    );
  });

  it('refuses the triggers that run with the base repository’s authority', () => {
    assert.match(
      ci(VALID.replace('  pull_request:\n', '  pull_request_target:\n')).join(),
      /pull_request_target trigger is not allowed/,
    );
    assert.match(
      ci(VALID.replace(/^on:\n(.*\n){3}/, 'on: [workflow_run]\n')).join(),
      /workflow_run trigger is not allowed/,
    );
  });

  it('refuses a reusable-workflow call it cannot follow, and a workflow with no jobs', () => {
    const call = VALID.replace(
      /jobs:\n[\s\S]*/,
      'jobs:\n  a:\n    uses: ./.github/workflows/other.yml\n',
    );
    assert.match(ci(call).join(), /calls a reusable workflow/);
    assert.match(ci(VALID.replace(/jobs:\n[\s\S]*/, 'jobs: {}\n')).join(), /no jobs/);
  });

  it('requires CI to run every part of npm run verify', () => {
    const verify = 'npm run ci:quality && npm run test:golden';
    assert.deepEqual(
      verifyProblems(
        verify,
        VALID.replace('npm run verify', 'npm run ci:quality && npm run test:golden'),
      ),
      [],
    );
    assert.deepEqual(
      verifyProblems(verify, VALID.replace('npm run verify', 'npm run ci:quality')),
      ['ci.yml: no step runs npm run test:golden, a part of npm run verify'],
    );
    assert.deepEqual(verifyProblems(undefined, VALID), [
      'package.json: the verify script runs no npm scripts',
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

  it('sorts by name, then version, and names an exemption nothing installs', () => {
    const lock = {
      packages: {
        'node_modules/a/node_modules/b': { version: '2.0.0' },
        'node_modules/b': { version: '1.0.0' },
      },
    };
    assert.deepEqual(
      lockedPackages(lock).map((pkg) => pkg.version),
      ['1.0.0', '2.0.0'],
    );
    assert.deepEqual(staleExemptions(lockedPackages(lock), ['b', 'gone']), ['gone']);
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

describe('GitHub Release notes', () => {
  it('put a section’s headings under What’s Changed, after its introduction', () => {
    assert.equal(
      githubNotes('First release.\n\n### Features\n\n- one'),
      "First release.\n\n## What's Changed\n\n### Features\n\n- one",
    );
    assert.equal(githubNotes('### Fixes\n\n- two'), "## What's Changed\n\n### Fixes\n\n- two");
  });
});

describe('changelog fragments', () => {
  const fragment = (name: string, body = '- A change.\n'): Fragment => ({
    name,
    type: name.split('.').at(-2) ?? '',
    body,
  });

  it('accept bullets of a known type, and refuse anything else', () => {
    assert.deepEqual(
      fragmentProblems(fragment('gui.feature.md', '- One,\n  continued.\n- Two.\n')),
      [],
    );
    assert.match(fragmentProblems(fragment('gui.misc.md')).join(), /the type is one of/);
    assert.match(
      fragmentProblems(fragment('gui.fix.md', 'Prose.\n')).join(),
      /the body is bullets/,
    );
    assert.match(fragmentProblems(fragment('GUI.fix.md')).join(), /name it/);
  });

  it('assemble into the version’s sections, in the guideline’s order, keeping what is there', () => {
    const changelog = '# Changelog\n\n## 0.1.0\n\nFirst.\n\n### Features\n\n- old\n';
    assert.equal(
      assemble(
        changelog,
        [
          fragment('b.docs.md', '- docs\n'),
          fragment('a.fix.md', '- fix\n'),
          fragment('c.feature.md', '- new\n'),
        ],
        '0.1.0',
      ),
      '# Changelog\n\n## 0.1.0\n\nFirst.\n\n### Features\n\n- old\n- new\n\n### Fixes\n\n- fix\n\n### Documentation\n\n- docs\n',
    );
    assert.equal(
      assemble(changelog, [fragment('a.fix.md', '- fix\n')], '0.2.0'),
      '# Changelog\n\n## 0.2.0\n\n### Fixes\n\n- fix\n\n## 0.1.0\n\nFirst.\n\n### Features\n\n- old\n',
    );
  });

  it('refuse an unknown or misordered heading in a version', () => {
    assert.deepEqual(changelogProblems('## 0.1.0\n\n### Features\n\n### Fixes\n'), []);
    assert.match(changelogProblems('## 0.1.0\n\n### Other\n').join(), /unknown section/);
    assert.match(
      changelogProblems('## 0.1.0\n\n### Fixes\n\n### Features\n').join(),
      /out of order/,
    );
  });

  it('keeps the Common Doc footer after the last version and out of its release notes', () => {
    const footer = [
      '<!-- This document follows common-doc-guidelines.md.',
      'See github.com/jlevy/practical-prose and review guidelines before editing.',
      '-->',
    ].join('\n');
    const section = '### Features\n\n- Existing.';
    const changelog = `# Changelog\n\n## 0.1.0\n\n${section}\n\n${footer}\n`;
    const dir = mkdtempSync(join(tmpdir(), 'vidtk-changelog-'));
    let result: string;
    try {
      writeFileSync(join(dir, 'a.feature.md'), `- Another.\n\n${footer}\n`);
      writeFileSync(join(dir, 'b.fix.md'), '- Fixed.\n');
      const fragments = readFragments(dir);
      assert.deepEqual(fragments.flatMap(fragmentProblems), []);
      result = assemble(changelog, fragments, '0.1.0');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    const expected = `${section}\n- Another.\n\n### Fixes\n\n- Fixed.`;
    assert.equal(result, `# Changelog\n\n## 0.1.0\n\n${expected}\n\n${footer}\n`);
    assert.equal(releaseNotes(result, '0.1.0'), expected);
    assert.equal(releaseNotes(`## 0.1.0\n\n${footer}\n`, '0.1.0'), undefined);
  });
});

describe('release plan', () => {
  const commit = 'a'.repeat(40);
  const tag = { event: 'tag' as const, commit, version: '1.2.0', tag: 'v1.2.0', onMain: true };

  it('resolves a tag on main, and a rehearsal by explicit commit and version', () => {
    assert.deepEqual(plan(tag), {
      commit,
      version: '1.2.0',
      tag: 'v1.2.0',
      rehearsal: false,
      prerelease: false,
    });
    const rehearsal = plan({
      event: 'dispatch',
      commit,
      version: '1.3.0-rc.1',
      requested: '1.3.0-rc.1',
      onMain: false,
    });
    assert.equal(rehearsal.rehearsal, true);
    assert.equal(rehearsal.prerelease, true);
  });

  it('refuses drift between the tag, the version, and main', () => {
    assert.throws(() => plan({ ...tag, tag: 'v1.2.1' }), /does not match/);
    assert.throws(() => plan({ ...tag, onMain: false }), /not on main/);
    assert.throws(() => plan({ ...tag, commit: 'main' }), /40 hex/);
    assert.throws(() => plan({ ...tag, version: '1.2' }), /not a release version/);
    assert.throws(
      () => plan({ event: 'dispatch', commit, version: '1.2.0', requested: '1.2.1', onMain: true }),
      /asked for 1\.2\.1/,
    );
  });
});

describe('release publishing', () => {
  it('orders versions by semver precedence', () => {
    assert.ok(compareVersions('0.10.0', '0.9.9') > 0);
    assert.ok(compareVersions('1.0.0', '1.0.0-rc.1') > 0);
    assert.ok(compareVersions('1.0.0-rc.1', '1.0.0-rc.2') < 0);
    assert.equal(compareVersions('0.1.0', '0.1.0'), 0);
  });

  it('always names a dist-tag, and never moves latest backwards', () => {
    assert.equal(distTag('0.1.0', undefined), 'latest');
    assert.equal(distTag('0.2.0', '0.1.0'), 'latest');
    assert.equal(distTag('0.3.0-rc.1', '0.2.0'), 'next');
    // A patch to an older line, which npm refuses to tag latest by default.
    assert.equal(distTag('0.1.1', '0.2.0'), 'release-0.1');
    assert.equal(distTag('0.2.0', '0.2.0'), 'release-0.2');
  });

  it('publishes a local tarball with provenance and an explicit dist-tag', () => {
    const tarball = 'release/vidtk-cli-0.1.0.tgz';
    assert.deepEqual(publishArgs(tarball, 'latest'), [
      'publish',
      resolve(tarball),
      '--access',
      'public',
      '--tag',
      'latest',
      '--provenance',
    ]);
  });

  it('limits both publishing jobs to protected v* tag pushes', () => {
    const workflow = parse(
      readFileSync(join(PACKAGE_ROOT, '.github/workflows/release.yml'), 'utf8'),
    ) as {
      on: { push: { tags: string[]; branches?: unknown } };
      jobs: Record<string, { needs?: string[]; if?: string; environment?: string }>;
    };
    assert.deepEqual(workflow.on.push, { tags: ['v*'] });
    const publishing = Object.entries(workflow.jobs).filter(
      ([, job]) => job.environment !== undefined || job.needs?.includes('publish-npm'),
    );
    assert.deepEqual(
      publishing.map(([name]) => name),
      ['publish-npm', 'github-release'],
    );
    for (const [, job] of publishing) {
      assert.ok(job.needs?.includes('plan'));
      assert.equal(
        job.if,
        "github.event_name == 'push' && github.ref_type == 'tag' && " +
          "startsWith(github.ref_name, 'v') && github.ref_protected && " +
          "needs.plan.outputs.rehearsal == 'false'",
      );
    }
  });
});

describe('release artifacts', () => {
  const tarball = artifact('vidtk-cli-1.2.0.tgz', new TextEncoder().encode('bytes'));

  it('records size, SHA-256, and npm’s integrity, and writes SHA256SUMS', () => {
    assert.equal(tarball.size, 5);
    assert.match(tarball.sha256, /^[0-9a-f]{64}$/);
    assert.match(tarball.integrity, /^sha512-/);
    const manifest = {
      version: '1.2.0',
      tag: 'v1.2.0',
      commit: 'c',
      run: 'r',
      artifacts: [tarball],
    };
    assert.equal(checksums(manifest), `${tarball.sha256}  vidtk-cli-1.2.0.tgz\n`);
  });

  it('classifies the registry as absent, identical, or conflicting, and refuses to guess', () => {
    assert.equal(registryState(404, undefined, tarball), 'absent');
    assert.equal(
      registryState(200, { dist: { integrity: tarball.integrity } }, tarball),
      'identical',
    );
    assert.equal(
      registryState(200, { dist: { integrity: 'sha512-other' } }, tarball),
      'conflicting',
    );
    assert.throws(() => registryState(503, undefined, tarball), /state is unknown/);
  });
});

describe('release retries', () => {
  const repo = 'jlevy/vidtk';
  const tar = artifact('vidtk-cli-1.2.0.tgz', Buffer.from('packed bytes'));
  const manifest = {
    version: '1.2.0',
    tag: 'v1.2.0',
    commit: SHA,
    run: `https://github.com/${repo}/actions/runs/2`,
    artifacts: [tar],
  };

  it('waits for SLSA provenance after the package and dist-tag are available', async () => {
    const request = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(Response.json({ attestations: [{ predicateType: 'npm-publish' }] }))
      .mockResolvedValueOnce(
        Response.json({ attestations: [{ predicateType: 'https://slsa.dev/provenance/v1' }] }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({}));
    assert.equal(await provenanceAvailable(manifest.version, request), false);
    assert.equal(await provenanceAvailable(manifest.version, request), false);
    assert.equal(await provenanceAvailable(manifest.version, request), true);
    await assert.rejects(provenanceAvailable(manifest.version, request), /HTTP 503/);
    await assert.rejects(provenanceAvailable(manifest.version, request), /invalid.*response/);
    assert.equal(
      request.mock.calls[0]?.[0],
      'https://registry.npmjs.org/-/npm/v1/attestations/vidtk-cli@1.2.0',
    );
  });

  it('finds the original dist-tag after newer versions and backports were published', () => {
    const history = {
      'dist-tags': { latest: '2.0.0', 'release-1.2': '1.2.2' },
      time: {
        '1.2.0': '2026-01-01',
        '2.0.0': '2026-02-01',
        '1.2.1': '2026-03-01',
        '1.2.2': '2026-04-01',
      },
    };
    assert.equal(previousDistTag('1.2.0', history), 'latest');
    assert.equal(previousDistTag('1.2.1', history), 'release-1.2');
    assert.throws(() => previousDistTag('1.0.1', history), /publication time/);
    assert.ok(tagVerified('1.2.0', 'latest', '2.0.0', true));
    assert.ok(tagVerified('1.2.1', 'release-1.2', '1.2.2', true));
    assert.ok(tagVerified('2.0.0-rc.2', 'next', '2.0.0-rc.10', true));
    assert.equal(tagVerified('1.2.0', 'latest', '2.0.0', false), false);
    assert.equal(tagVerified('1.2.1', 'release-1.2', '2.0.0', true), false);
    assert.equal(tagVerified('1.2.1', 'release-1.2', undefined, true), false);
  });

  it('requires a verified bundle for the frozen digest, signed workflow, tag and source commit', () => {
    // Self-signed test certificate with this workflow URI as its only SAN. npm checks
    // the real certificate chain and bundle signature before returning the audit report.
    const rawBytes =
      'MIIBbjCCASCgAwIBAgIUaqyETsZhSYXYhQlbkL8BX4zdRW8wBQYDK2VwMA8xDTALBgNVBAMMBHRlc3QwHhcNMjYxMjAzMDQwMzE4WhcNMjYxMjA0MDQwMzE4WjAPMQ0wCwYDVQQDDAR0ZXN0MCowBQYDK2VwAyEAzbYq40ysBe/Up1/3qqh8zxckcRdTvLJtJAbjjK4L9jGjgY0wgYowHQYDVR0OBBYEFH6lodDuEA0CdKFdH4v7zeJV5TuBMA8GA1UdEwEB/wQFMAMBAf8wWAYDVR0RBFEwT4ZNaHR0cHM6Ly9naXRodWIuY29tL2psZXZ5L3ZpZHRrLy5naXRodWIvd29ya2Zsb3dzL3JlbGVhc2UueW1sQHJlZnMvdGFncy92MS4yLjAwBQYDK2VwA0EAVeMcfuI2q1F5VC6GIrnIxujo9lSAmgmvxevwd0k1ICOo8sbargfsRiVz6BaKwTob2iKtUkvMzxcZn/b51n4GAQ==';
    const repository = `https://github.com/${repo}`;
    const ref = `refs/tags/${manifest.tag}`;
    const slsa = 'https://slsa.dev/provenance/v1';
    const workflow = { ref, repository, path: '.github/workflows/release.yml' };
    const source = { uri: `git+${repository}@${ref}`, digest: { gitCommit: SHA } };
    const sha512 = Buffer.from(tar.integrity.slice('sha512-'.length), 'base64').toString('hex');
    const subject = { name: `pkg:npm/vidtk-cli@${manifest.version}`, digest: { sha512 } };
    const statement = {
      predicateType: slsa,
      subject: [subject],
      predicate: {
        buildDefinition: { externalParameters: { workflow }, resolvedDependencies: [source] },
      },
    };
    const report = () =>
      JSON.stringify({
        verified: [
          {
            name: 'vidtk-cli',
            version: manifest.version,
            attestationBundles: [
              {
                predicateType: slsa,
                bundle: {
                  dsseEnvelope: {
                    payload: Buffer.from(JSON.stringify(statement)).toString('base64'),
                  },
                  verificationMaterial: { certificate: { rawBytes } },
                },
              },
            ],
          },
        ],
      });
    verifyPublisher(report(), manifest, repository);
    subject.digest.sha512 = '0'.repeat(128);
    assert.throws(() => {
      verifyPublisher(report(), manifest, repository);
    }, /digest/);
    subject.digest.sha512 = sha512;
    assert.throws(() => {
      verifyPublisher('{"verified":[]}', manifest, repository);
    }, /missing/);
    assert.throws(() => {
      verifyPublisher(report(), { ...manifest, commit: '0'.repeat(40) }, repository);
    }, /provenance/);
    workflow.path = '.github/workflows/other.yml';
    assert.throws(() => {
      verifyPublisher(report(), manifest, repository);
    }, /provenance/);
    workflow.path = '.github/workflows/release.yml';
    const other = 'https://github.com/other/vidtk';
    workflow.repository = other;
    source.uri = `git+${other}@${ref}`;
    assert.throws(() => {
      verifyPublisher(report(), manifest, other);
    }, /provenance/);
  });

  it('creates only an absent release and rechecks the complete asset set after create', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vidtk-retry-'));
    const api = `repos/${repo}/releases`;
    const published = {
      id: 42,
      tag_name: manifest.tag,
      draft: false,
      prerelease: false,
      immutable: true,
    };
    const sum = checksums(manifest);
    const remote = { ...manifest, run: `https://github.com/${repo}/actions/runs/1` };
    const digest = (s: string) => `sha256:${createHash('sha256').update(s).digest('hex')}`;
    const expected = [
      { id: 1, name: tar.file, state: 'uploaded', digest: `sha256:${tar.sha256}` },
      { id: 2, name: 'manifest.json', state: 'uploaded', digest: digest(JSON.stringify(remote)) },
      { id: 3, name: 'SHA256SUMS', state: 'uploaded', digest: digest(sum) },
    ];
    let releases = [published];
    let assets = expected;
    let remoteManifest = remote;
    let releaseResponse: string | undefined;
    let creates = 0;
    let tagCommit = SHA;
    const read = (_program: string, args: readonly string[]): string => {
      switch (args.at(-1)) {
        case `repos/${repo}/commits/refs%2Ftags%2Fv1.2.0`:
          return tagCommit;
        case `${api}?per_page=100`:
          return releaseResponse ?? JSON.stringify([[], releases]);
        case `${api}/42/assets?per_page=100`:
          return JSON.stringify([assets]);
        case `${api}/assets/2`:
          return JSON.stringify(remoteManifest);
        default:
          throw new Error('unexpected API endpoint');
      }
    };
    const write = (_program: string, args: readonly string[]) => {
      assert.deepEqual(args.slice(0, 3), ['release', 'create', manifest.tag]);
      creates++;
      releases = [published];
    };
    const check = () => {
      githubRelease(dir, read, write);
    };
    vi.stubEnv('GH_REPO', repo);
    try {
      writeFileSync(join(dir, tar.file), 'packed bytes');
      writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest));
      writeFileSync(join(dir, 'SHA256SUMS'), sum);
      check();
      assert.equal(creates, 0);
      tagCommit = '0'.repeat(40);
      assert.throws(check, /remote tag/);
      tagCommit = SHA;
      releases = [{ ...published, draft: true }];
      assert.throws(check, /draft/);
      releases = [{ ...published, immutable: false }];
      assert.throws(check, /mutable/);
      releaseResponse = '[{}]';
      assert.throws(check, /unknown/);
      assert.throws(() => {
        githubRelease(
          dir,
          () => {
            throw new Error('HTTP 503');
          },
          write,
        );
      }, /503/);
      releaseResponse = undefined;
      releases = [published];
      for (const invalid of [
        expected.slice(0, 2),
        [...expected, expected[0]!],
        expected.map((a) => ({ ...a, state: 'starter' })),
      ]) {
        assets = invalid;
        assert.throws(check, /assets/);
      }
      for (const name of [tar.file, 'manifest.json', 'SHA256SUMS']) {
        assets = expected.map((a) => (a.name === name ? { ...a, digest: 'sha256:other' } : a));
        assert.throws(check, /digest/);
      }
      assets = expected;
      remoteManifest = { ...remote, commit: '0'.repeat(40) };
      assert.throws(check, /conflicting manifest/);
      remoteManifest = { ...remote, run: 'https://github.com/other/repo/actions/runs/1' };
      assert.throws(check, /conflicting manifest/);
      assert.equal(creates, 0);
      remoteManifest = remote;
      releases = [];
      check();
      assert.equal(creates, 1);
      releases = [];
      assets = expected.slice(1);
      assert.throws(check, /assets/);
      assert.equal(creates, 2);
      writeFileSync(join(dir, 'SHA256SUMS'), 'wrong checksum');
      assert.throws(check, /frozen manifest/);
      assert.equal(creates, 2);
    } finally {
      vi.unstubAllEnvs();
      rmSync(dir, { force: true, recursive: true });
    }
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
      rmSync(bin, { recursive: true, force: true });
    }
  });
});
