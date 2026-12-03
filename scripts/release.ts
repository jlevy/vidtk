/**
 * The release state machine's programs, `node dist/scripts/release.js <step> …`, called by
 * .github/workflows/release.yml (docs/publishing.md has the procedure):
 *
 * - `plan`: resolve one immutable identity (commit, version, tag) from a `v*` tag, which
 *   must name package.json's version on a commit of main, or from a rehearsal's explicit
 *   commit and version; print it as `key=value` lines.
 * - `package <dir>`: pack once, check the built CLI's version, and write the frozen artifact
 *   manifest, SHA256SUMS, the release notes, and a copy of these programs into <dir>.
 * - `verify-artifact <dir>`: the tarball's bytes are the manifest's.
 * - `dry-run-publish <dir>`: exercise the publish command against the local archive.
 * - `publish-npm <dir>`: classify the registry's state for the version as absent,
 *   identical, or conflicting; publish only when absent, under an explicit dist-tag, fail
 *   on a conflict, then wait for the bytes, dist-tag, and attestation to appear.
 *   Verify the signed provenance and run the installed bin.
 * - `github-release <dir>`: create the GitHub Release with the artifacts when absent,
 *   accept an identical one, and fail on a different one.
 *
 * The `package` step copies this program and its local imports beside the artifacts
 * so the publish jobs run without installing dependencies.
 */

import { createHash, X509Certificate } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { writeFileAtomic, writeJsonAtomic } from '../src/core/fsutil.js';
import { NPM_PACKAGE_NAME } from '../src/core/package-identity.js';
import { fail, output, run } from './lib/process.js';
import { githubNotes, releaseNotes } from './release-notes.js';

const NPM_REGISTRY = 'https://registry.npmjs.org';
const REGISTRY_PACKAGE = `${NPM_REGISTRY}/${NPM_PACKAGE_NAME}`;
const SLSA_PROVENANCE = 'https://slsa.dev/provenance/v1';
const SEMVER = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
const COMMIT = /^[0-9a-f]{40}$/;

/** One release unit: everything later steps act on. */
export interface Plan {
  commit: string;
  version: string;
  tag: string;
  rehearsal: boolean;
  prerelease: boolean;
}

export interface PlanInput {
  /** `tag` for a pushed `v*` tag, `dispatch` for a rehearsal. */
  event: 'tag' | 'dispatch';
  commit: string;
  /** package.json's version at `commit`. */
  version: string;
  /** The pushed tag's name, for `tag`. */
  tag?: string;
  /** The rehearsal's requested version, for `dispatch`. */
  requested?: string;
  /** Whether `commit` is on main. */
  onMain: boolean;
}

/** The plan for an input, or why there is none. */
export function plan(input: PlanInput): Plan {
  if (!COMMIT.test(input.commit)) {
    throw new Error(`the commit must be 40 hex digits, not ${input.commit}`);
  }
  if (!SEMVER.test(input.version)) {
    throw new Error(`package.json's version ${input.version} is not a release version`);
  }
  const tag = `v${input.version}`;
  if (input.event === 'tag') {
    if (input.tag !== tag) {
      throw new Error(
        `tag ${input.tag ?? '(none)'} does not match package.json's version ${input.version}`,
      );
    }
    if (!input.onMain) {
      throw new Error(`${tag} names ${input.commit}, which is not on main`);
    }
  } else if (input.requested !== input.version) {
    throw new Error(
      `the rehearsal asked for ${input.requested ?? '(none)'}, but ${input.commit} has version ${input.version}`,
    );
  }
  return {
    commit: input.commit,
    version: input.version,
    tag,
    rehearsal: input.event === 'dispatch',
    prerelease: input.version.includes('-'),
  };
}

export interface Artifact {
  file: string;
  size: number;
  sha256: string;
  /** npm's Subresource Integrity form, which the registry reports as dist.integrity. */
  integrity: string;
}

export interface Manifest {
  version: string;
  tag: string;
  commit: string;
  run: string;
  artifacts: Artifact[];
}

export function artifact(file: string, bytes: Uint8Array): Artifact {
  return {
    file,
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
  };
}

/** SHA256SUMS for a manifest, in `sha256sum -c` form. */
export function checksums(manifest: Manifest): string {
  return manifest.artifacts.map((a) => `${a.sha256}  ${a.file}\n`).join('');
}

/** Order two versions by semver precedence: negative, zero, or positive. */
export function compareVersions(a: string, b: string): number {
  const [coreA = '', preA] = a.split(/-(.*)/s);
  const [coreB = '', preB] = b.split(/-(.*)/s);
  const partsA = coreA.split('.').map(Number);
  const partsB = coreB.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const difference = (partsA[i] ?? 0) - (partsB[i] ?? 0);
    if (difference !== 0) {
      return difference;
    }
  }
  if (preA === undefined || preB === undefined) {
    // A release outranks its own prereleases.
    return preA === undefined ? (preB === undefined ? 0 : 1) : -1;
  }
  const left = preA.split('.');
  const right = preB.split('.');
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const x = left[i]!;
    const y = right[i]!;
    if (x === y) {
      continue;
    }
    const numericX = /^\d+$/.test(x);
    const numericY = /^\d+$/.test(y);
    if (numericX && numericY) {
      return BigInt(x) < BigInt(y) ? -1 : 1;
    }
    if (numericX !== numericY) {
      return numericX ? -1 : 1;
    }
    return x < y ? -1 : 1;
  }
  return left.length - right.length;
}

/**
 * The dist-tag a version is published under, always passed explicitly: npm refuses to
 * apply `latest` implicitly to a prerelease, or to a version below one it already has.
 * A prerelease is `next`; a version above the current `latest` (or the first) is
 * `latest`; any other, a patch to an older line, is `release-<major>.<minor>`, so
 * `latest` never moves backwards.
 */
export function distTag(version: string, latest: string | undefined): string {
  if (version.includes('-')) {
    return 'next';
  }
  if (latest === undefined || compareVersions(version, latest) > 0) {
    return 'latest';
  }
  const [major, minor] = version.split('.');
  return `release-${major ?? '0'}.${minor ?? '0'}`;
}

/** npm interprets a path such as release/package.tgz as a GitHub shorthand. */
export function publishArgs(tarball: string, tag: string): string[] {
  return ['publish', resolve(tarball), '--access', 'public', '--tag', tag, '--provenance'];
}

export type RegistryState = 'absent' | 'identical' | 'conflicting';

/** The registry's state for the version, from `GET /<name>/<version>` (status and body). */
export function registryState(status: number, body: unknown, expected: Artifact): RegistryState {
  if (status === 404) {
    return 'absent';
  }
  if (status !== 200) {
    throw new Error(
      `the registry answered ${status}; its state is unknown, so nothing is published`,
    );
  }
  const integrity = (body as { dist?: { integrity?: unknown } } | null)?.dist?.integrity;
  return integrity === expected.integrity ? 'identical' : 'conflicting';
}

/** The files `package` copies so a publish job can run this program without an install. */
export const TOOL_FILES = [
  'scripts/release.js',
  'scripts/release-notes.js',
  'scripts/lib/process.js',
  'src/core/fsutil.js',
  'src/core/package-identity.js',
];

function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
}

/** The manifest's one tarball, after checking its bytes. */
function verifiedTarball(dir: string): { manifest: Manifest; tarball: Artifact } {
  const manifest = readManifest(dir);
  const [tarball] = manifest.artifacts;
  if (
    !SEMVER.test(manifest.version) ||
    manifest.tag !== `v${manifest.version}` ||
    !COMMIT.test(manifest.commit)
  ) {
    throw new Error('the manifest has an invalid release identity');
  }
  if (
    manifest.artifacts.length !== 1 ||
    tarball?.file !== `${NPM_PACKAGE_NAME}-${manifest.version}.tgz`
  ) {
    throw new Error('the manifest must name exactly the release version’s tarball');
  }
  const actual = artifact(tarball.file, readFileSync(join(dir, tarball.file)));
  if (
    !isDeepStrictEqual(actual, tarball) ||
    readFileSync(join(dir, 'SHA256SUMS'), 'utf8') !== checksums(manifest)
  ) {
    throw new Error(`${tarball.file} or SHA256SUMS differs from the frozen manifest`);
  }
  return { manifest, tarball };
}

function env(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    throw new Error(`${name} is not set`);
  }
  return value;
}

function planStep(): void {
  const event = env('GITHUB_EVENT_NAME') === 'workflow_dispatch' ? 'dispatch' : 'tag';
  const commit =
    event === 'dispatch' ? env('INPUT_COMMIT') : output('git', ['rev-parse', 'HEAD']).trim();
  const manifest = JSON.parse(output('git', ['show', `${commit}:package.json`])) as {
    version: string;
  };
  let onMain = true;
  try {
    run('git', ['merge-base', '--is-ancestor', commit, 'origin/main']);
  } catch {
    onMain = false;
  }
  const resolved = plan({
    event,
    commit,
    version: manifest.version,
    ...(event === 'tag' ? { tag: env('GITHUB_REF_NAME') } : { requested: env('INPUT_VERSION') }),
    onMain,
  });
  for (const [key, value] of Object.entries(resolved)) {
    process.stdout.write(`${key}=${String(value)}\n`);
    process.stderr.write(`plan: ${key} = ${String(value)}\n`);
  }
}

function packageStep(dir: string): void {
  const version = env('VERSION');
  mkdirSync(dir, { recursive: true });
  const cli = output('node', ['dist/src/cli/main.js', '--version']).trim();
  if (cli !== version) {
    throw new Error(`the built CLI reports ${cli}, not ${version}`);
  }
  const [packed] = JSON.parse(output('npm', ['pack', '--json', '--pack-destination', dir])) as {
    filename: string;
  }[];
  if (packed?.filename !== `${NPM_PACKAGE_NAME}-${version}.tgz`) {
    throw new Error(
      `npm pack wrote ${packed?.filename ?? 'nothing'}, not ${NPM_PACKAGE_NAME}-${version}.tgz`,
    );
  }
  const manifest: Manifest = {
    version,
    tag: env('TAG'),
    commit: env('COMMIT'),
    run: `${env('GITHUB_SERVER_URL')}/${env('GITHUB_REPOSITORY')}/actions/runs/${env('GITHUB_RUN_ID')}`,
    artifacts: [artifact(packed.filename, readFileSync(join(dir, packed.filename)))],
  };
  writeJsonAtomic(join(dir, 'manifest.json'), manifest);
  writeFileAtomic(join(dir, 'SHA256SUMS'), checksums(manifest));
  const notes = releaseNotes(readFileSync('CHANGELOG.md', 'utf8'), version);
  if (notes === undefined) {
    throw new Error(`CHANGELOG.md has no section for ${version}`);
  }
  writeFileAtomic(join(dir, 'release-notes.md'), `${githubNotes(notes)}\n`);
  const built = join(dirname(fileURLToPath(import.meta.url)), '..');
  for (const file of TOOL_FILES) {
    mkdirSync(dirname(join(dir, 'tool', file)), { recursive: true });
    copyFileSync(join(built, file), join(dir, 'tool', file));
  }
  writeJsonAtomic(join(dir, 'tool', 'package.json'), { type: 'module', private: true });
  // The copy must run on its own, as the publish jobs run it.
  run('node', [join(dir, 'tool', 'scripts', 'release.js'), 'verify-artifact', dir]);
}

/** Verify npm reads the frozen archive, from the same relative directory as publish. */
function dryRunPublish(dir: string): void {
  const { manifest, tarball } = verifiedTarball(dir);
  const cache = mkdtempSync(join(tmpdir(), 'vidtk-publish-dry-run-'));
  try {
    // Offline with an empty cache also works when this version is already published.
    const json = output('npm', [
      ...publishArgs(join(dir, tarball.file), distTag(manifest.version, undefined)),
      '--dry-run',
      '--offline',
      '--ignore-scripts',
      '--json',
      '--cache',
      cache,
    ]);
    const result = JSON.parse(json) as Record<
      string,
      { name?: string; version?: string; size?: number; integrity?: string }
    >;
    const pkg = result[NPM_PACKAGE_NAME];
    if (
      pkg?.name !== NPM_PACKAGE_NAME ||
      pkg.version !== manifest.version ||
      pkg.size !== tarball.size ||
      pkg.integrity !== tarball.integrity
    ) {
      throw new Error('npm dry run did not read the frozen tarball in the release manifest');
    }
    process.stdout.write(
      `npm dry run: ${NPM_PACKAGE_NAME}@${manifest.version} ${tarball.integrity}\n`,
    );
  } finally {
    rmSync(cache, { recursive: true, force: true });
  }
}

async function fetchState(tarball: Artifact, version: string): Promise<RegistryState> {
  const response = await fetch(`${REGISTRY_PACKAGE}/${version}`, {
    signal: AbortSignal.timeout(30_000),
  });
  const body: unknown = response.status === 200 ? await response.json() : undefined;
  return registryState(response.status, body, tarball);
}

interface PackageHistory {
  'dist-tags': Record<string, string>;
  time: Record<string, string>;
}

async function packageHistory(): Promise<PackageHistory> {
  const response = await fetch(REGISTRY_PACKAGE, {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    return { 'dist-tags': {}, time: {} };
  }
  if (response.status !== 200) {
    throw new Error(`npm package history returned ${response.status}`);
  }
  const history = (await response.json()) as Partial<PackageHistory>;
  const tags = history['dist-tags'];
  if (
    !tags ||
    typeof tags !== 'object' ||
    Array.isArray(tags) ||
    !history.time ||
    typeof history.time !== 'object' ||
    Array.isArray(history.time) ||
    Object.values(tags).some((v) => typeof v !== 'string' || !SEMVER.test(v))
  ) {
    throw new Error('invalid npm package history or dist-tags');
  }
  return { 'dist-tags': tags, time: history.time };
}

/** Recover the original channel even after latest or an older line has advanced. */
export function previousDistTag(version: string, history: PackageHistory): string {
  if (version.includes('-')) {
    return 'next';
  }
  const published = Date.parse(history.time[version] ?? '');
  if (!Number.isFinite(published)) {
    throw new Error(`missing npm publication time for ${version}`);
  }
  const olderLine = Object.entries(history.time).some(([other, time]) => {
    if (!SEMVER.test(other) || other.includes('-') || compareVersions(other, version) <= 0) {
      return false;
    }
    const otherPublished = Date.parse(time);
    if (!Number.isFinite(otherPublished) || otherPublished === published) {
      throw new Error(`ambiguous npm publication order for ${version} and ${other}`);
    }
    return otherPublished < published;
  });
  return olderLine ? `release-${version.split('.').slice(0, 2).join('.')}` : 'latest';
}

export function tagVerified(
  version: string,
  tag: string,
  current: string | undefined,
  retry: boolean,
): boolean {
  if (current === version) {
    return true;
  }
  if (!retry || !current || !SEMVER.test(current) || compareVersions(current, version) <= 0) {
    return false;
  }
  if (tag === 'next') {
    return current.includes('-');
  }
  if (current.includes('-')) {
    return false;
  }
  return tag === 'latest' || tag === `release-${current.split('.').slice(0, 2).join('.')}`;
}

interface SignedBundle {
  predicateType: string;
  bundle: {
    dsseEnvelope: { payload: string };
    verificationMaterial: {
      certificate?: { rawBytes: string };
      x509CertificateChain?: { certificates: { rawBytes: string }[] };
    };
  };
}

interface ProvenanceStatement {
  predicateType: string;
  subject?: { name: string; digest: { sha512: string } }[];
  predicate: {
    buildDefinition: {
      externalParameters: { workflow: { repository: string; path: string; ref: string } };
      resolvedDependencies: { uri: string; digest: { gitCommit: string } }[];
    };
  };
}

/** npm verified the Sigstore signature and its subject's package, version, and SHA-512. */
export function verifyPublisher(report: string, manifest: Manifest, repository: string): void {
  const audit = JSON.parse(report) as {
    verified?: { name: string; version: string; attestationBundles: SignedBundle[] }[];
  };
  const target = audit.verified?.find(
    (p) => p.name === NPM_PACKAGE_NAME && p.version === manifest.version,
  );
  const attestations =
    target?.attestationBundles.filter((a) => a.predicateType === SLSA_PROVENANCE) ?? [];
  if (attestations.length !== 1) {
    throw new Error(
      `missing or ambiguous verified SLSA provenance for ${NPM_PACKAGE_NAME}@${manifest.version}`,
    );
  }
  const { dsseEnvelope, verificationMaterial } = attestations[0]!.bundle;
  const statement = JSON.parse(
    Buffer.from(dsseEnvelope.payload, 'base64').toString('utf8'),
  ) as ProvenanceStatement;
  const targetIntegrity = manifest.artifacts[0]?.integrity ?? '';
  const expectedDigest = Buffer.from(targetIntegrity.slice('sha512-'.length), 'base64').toString(
    'hex',
  );
  if (
    !targetIntegrity.startsWith('sha512-') ||
    !statement.subject?.some(
      (subject) =>
        subject.name === `pkg:npm/${NPM_PACKAGE_NAME}@${manifest.version}` &&
        subject.digest.sha512 === expectedDigest,
    )
  ) {
    throw new Error(
      `the signed provenance digest does not match the frozen tarball for ${manifest.tag}`,
    );
  }

  const definition = statement.predicate.buildDefinition;
  const path = '.github/workflows/release.yml';
  const ref = `refs/tags/${manifest.tag}`;
  const raw =
    verificationMaterial.certificate?.rawBytes ??
    verificationMaterial.x509CertificateChain?.certificates[0]?.rawBytes;
  if (
    !raw ||
    new X509Certificate(Buffer.from(raw, 'base64')).subjectAltName !==
      `URI:${repository}/${path}@${ref}` ||
    statement.predicateType !== SLSA_PROVENANCE ||
    !isDeepStrictEqual(definition.externalParameters.workflow, { repository, path, ref }) ||
    !definition.resolvedDependencies.some(
      (dep) => dep.uri === `git+${repository}@${ref}` && dep.digest.gitCommit === manifest.commit,
    )
  ) {
    throw new Error(
      `the verified provenance does not identify the release workflow, tag, and commit for ${manifest.tag}`,
    );
  }
}

/** Check visibility only. npm audit verifies the cryptographic evidence after this. */
export async function provenanceAvailable(version: string, request = fetch): Promise<boolean> {
  const url = `${NPM_REGISTRY}/-/npm/v1/attestations/${NPM_PACKAGE_NAME}@${version}`;
  const response = await request(url, { cache: 'no-store', signal: AbortSignal.timeout(30_000) });
  if (response.status === 404) {
    return false;
  }
  if (response.status !== 200) {
    throw new Error(`npm attestation state for ${version} is unknown (HTTP ${response.status})`);
  }
  const body = (await response.json()) as {
    attestations?: ({ predicateType?: string } | null)[];
  } | null;
  if (!Array.isArray(body?.attestations)) {
    throw new Error(`invalid npm attestations response for ${version}`);
  }
  return body.attestations.some((entry) => entry?.predicateType === SLSA_PROVENANCE);
}

const POLLS = 10;
const POLL_EVERY_MS = 30_000;

async function publishNpm(dir: string): Promise<void> {
  const { manifest, tarball } = verifiedTarball(dir);
  const state = await fetchState(tarball, manifest.version);
  process.stdout.write(`npm: ${NPM_PACKAGE_NAME}@${manifest.version} is ${state}\n`);
  if (state === 'conflicting') {
    throw new Error(
      `npm already has ${NPM_PACKAGE_NAME}@${manifest.version} with other bytes; never replace them`,
    );
  }
  const retry = state === 'identical';
  const history = await packageHistory();
  const tag = retry
    ? previousDistTag(manifest.version, history)
    : distTag(manifest.version, history['dist-tags'].latest);
  if (!retry) {
    run('npm', publishArgs(join(dir, tarball.file), tag));
  }
  // The attestation can become visible later than the package and its dist-tag.
  for (let poll = 1; ; poll++) {
    const now = await fetchState(tarball, manifest.version);
    if (now === 'conflicting') {
      throw new Error(`npm serves conflicting bytes for ${NPM_PACKAGE_NAME}@${manifest.version}`);
    }
    if (
      now === 'identical' &&
      tagVerified(manifest.version, tag, (await packageHistory())['dist-tags'][tag], retry) &&
      (await provenanceAvailable(manifest.version))
    ) {
      break;
    }
    if (poll === POLLS) {
      throw new Error(
        `npm has not verified ${NPM_PACKAGE_NAME}@${manifest.version}, dist-tag ${tag}, and provenance after ${POLLS} polls`,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_EVERY_MS));
  }
  const prefix = mkdtempSync(join(tmpdir(), 'vidtk-installed-'));
  try {
    run('npm', [
      'install',
      '--prefix',
      prefix,
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      `${NPM_PACKAGE_NAME}@${manifest.version}`,
    ]);
    const report = output('npm', ['audit', 'signatures', '--json', '--include-attestations'], {
      cwd: prefix,
    });
    verifyPublisher(report, manifest, `https://github.com/${env('GITHUB_REPOSITORY')}`);
    const installed = output(join(prefix, 'node_modules', '.bin', 'vidtk'), ['--version']).trim();
    if (installed !== manifest.version) {
      throw new Error(`the installed vidtk reports ${installed}, not ${manifest.version}`);
    }
  } finally {
    rmSync(prefix, { recursive: true, force: true });
  }
  process.stdout.write(
    `npm: ${NPM_PACKAGE_NAME}@${manifest.version} is published, served, and runs\n`,
  );
}

interface GitHubAsset {
  id: number;
  name: string;
  state: string;
  digest: string;
}

/** A read error, bad page, or ambiguous match must never authorize creation. */
function githubList<T>(path: string, read: typeof output): T[] {
  const pages: unknown = JSON.parse(read('gh', ['api', '--paginate', '--slurp', path]));
  if (!Array.isArray(pages) || pages.length === 0 || !pages.every(Array.isArray)) {
    throw new Error(`unknown GitHub state for ${path}`);
  }
  return (pages as T[][]).flat();
}

export function githubRelease(dir: string, read = output, write = run): void {
  const { manifest, tarball } = verifiedTarball(dir);
  const repo = env('GH_REPO');
  const endpoint = `repos/${repo}/releases`;
  const runPrefix = `https://github.com/${repo}/actions/runs/`;
  const producer = (url: string): boolean =>
    typeof url === 'string' &&
    url.startsWith(runPrefix) &&
    /^[1-9]\d*$/.test(url.slice(runPrefix.length));
  if (!producer(manifest.run)) {
    throw new Error('the manifest must identify a producer run in this repository');
  }

  function verifyExisting(): boolean {
    const tagPath = encodeURIComponent(`refs/tags/${manifest.tag}`);
    if (
      read('gh', ['api', '--jq', '.sha', `repos/${repo}/commits/${tagPath}`]).trim() !==
      manifest.commit
    ) {
      throw new Error(`the remote tag ${manifest.tag} does not resolve to the frozen commit`);
    }
    // A write-capable token's list includes drafts that the published-tag lookup can miss.
    const releases = githubList<{
      id: number;
      tag_name: string;
      draft?: boolean;
      prerelease: boolean;
      immutable?: boolean;
    }>(`${endpoint}?per_page=100`, read);
    if (releases.some((release) => typeof release.tag_name !== 'string')) {
      throw new Error('unknown GitHub release tag in list');
    }
    const matches = releases.filter((release) => release.tag_name === manifest.tag);
    if (matches.length === 0) {
      return false;
    }
    const [release] = matches;
    if (
      matches.length !== 1 ||
      !release ||
      !Number.isSafeInteger(release.id) ||
      release.draft !== false ||
      release.prerelease !== manifest.version.includes('-')
    ) {
      throw new Error(
        `inspect the GitHub Release for ${manifest.tag}; for a draft, compare all staged files with the frozen artifacts, upload only verified missing files, and publish the complete draft before retrying`,
      );
    }
    if (release.immutable !== true) {
      throw new Error(
        `the GitHub Release ${manifest.tag} is mutable. Check repository immutable releases settings`,
      );
    }
    const assets = githubList<GitHubAsset>(`${endpoint}/${release.id}/assets?per_page=100`, read);
    const names = [tarball.file, 'manifest.json', 'SHA256SUMS'].sort();
    if (
      !isDeepStrictEqual(assets.map((a) => a.name).sort(), names) ||
      assets.some((a) => a.state !== 'uploaded' || !Number.isSafeInteger(a.id))
    ) {
      throw new Error(
        `the GitHub Release ${manifest.tag} has missing, extra, or incomplete assets`,
      );
    }
    for (const asset of assets) {
      let expected: string;
      if (asset.name === 'manifest.json') {
        const content = read('gh', [
          'api',
          '-H',
          'Accept: application/octet-stream',
          `${endpoint}/assets/${asset.id}`,
        ]);
        const remote = JSON.parse(content) as Manifest;
        if (!producer(remote.run) || !isDeepStrictEqual(remote, { ...manifest, run: remote.run })) {
          throw new Error(`the GitHub Release ${manifest.tag} has a conflicting manifest`);
        }
        expected = createHash('sha256').update(content).digest('hex');
      } else {
        expected =
          asset.name === tarball.file
            ? tarball.sha256
            : createHash('sha256').update(checksums(manifest)).digest('hex');
      }
      if (asset.digest !== `sha256:${expected}`) {
        throw new Error(
          `the GitHub Release ${manifest.tag} has a conflicting or missing digest for ${asset.name}`,
        );
      }
    }
    return true;
  }

  if (!verifyExisting()) {
    write('gh', [
      'release',
      'create',
      manifest.tag,
      '--verify-tag',
      '--title',
      `vidtk ${manifest.version}`,
      '--notes-file',
      join(dir, 'release-notes.md'),
      ...(manifest.version.includes('-') ? ['--prerelease'] : []),
      join(dir, tarball.file),
      join(dir, 'manifest.json'),
      join(dir, 'SHA256SUMS'),
    ]);
    if (!verifyExisting()) {
      throw new Error(`GitHub does not list the new Release ${manifest.tag}`);
    }
  }
  process.stdout.write(`github: verified ${manifest.tag} and all three assets\n`);
}

async function main([step, dir]: string[]): Promise<void> {
  if (step === 'plan') {
    planStep();
  } else if (dir === undefined) {
    throw new Error(
      'usage: release plan | package|verify-artifact|dry-run-publish|publish-npm|github-release <dir>',
    );
  } else if (step === 'package') {
    packageStep(dir);
  } else if (step === 'verify-artifact') {
    const { tarball } = verifiedTarball(dir);
    process.stdout.write(`${tarball.file}: ${tarball.sha256}\n`);
  } else if (step === 'dry-run-publish') {
    dryRunPublish(dir);
  } else if (step === 'publish-npm') {
    await publishNpm(dir);
  } else if (step === 'github-release') {
    githubRelease(dir);
  } else {
    throw new Error(`unknown step ${step ?? '(none)'}`);
  }
}

if (process.argv[1]?.endsWith('release.js')) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    fail('release', error);
  });
}
