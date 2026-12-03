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
 * - `publish-npm <dir>`: classify the registry's state for the version as absent,
 *   identical, or conflicting; publish only when absent, under an explicit dist-tag, fail
 *   on a conflict, then poll the registry until it serves these bytes and run the
 *   installed bin.
 * - `bootstrap <dir>`: the maintainer's one-time first publish, by hand, of a
 *   rehearsal's artifact, without provenance (which needs a CI provider), so the tag's
 *   run later finds the same bytes on npm and goes on to the GitHub Release.
 * - `github-release <dir>`: create the GitHub Release with the artifacts when absent,
 *   accept an identical one, and fail on a different one.
 *
 * It imports only Node, ./lib/process.js, ./release-notes.js, and src/core/fsutil.js, which
 * `package` copies beside the artifacts so the publish jobs run it without an install.
 */

import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { writeFileAtomic, writeJsonAtomic } from '../src/core/fsutil.js';
import { fail, output, run } from './lib/process.js';
import { githubNotes, releaseNotes } from './release-notes.js';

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
  return preA < preB ? -1 : preA > preB ? 1 : 0;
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

/** `npm publish`'s arguments for a tarball; provenance needs a CI provider's OIDC. */
export function publishArgs(tarball: string, tag: string, provenance: boolean): string[] {
  return [
    'publish',
    tarball,
    '--access',
    'public',
    '--tag',
    tag,
    provenance ? '--provenance' : '--provenance=false',
  ];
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
];

function readManifest(dir: string): Manifest {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
}

/** The manifest's one tarball, after checking its bytes. */
function verifiedTarball(dir: string): { manifest: Manifest; tarball: Artifact } {
  const manifest = readManifest(dir);
  const tarball = manifest.artifacts.find((a) => a.file.endsWith('.tgz'));
  if (tarball === undefined) {
    throw new Error('the manifest names no tarball');
  }
  const actual = artifact(tarball.file, readFileSync(join(dir, tarball.file)));
  if (actual.sha256 !== tarball.sha256 || actual.size !== tarball.size) {
    throw new Error(`${tarball.file} is not the bytes the manifest froze`);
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
  if (packed?.filename !== `vidtk-${version}.tgz`) {
    throw new Error(`npm pack wrote ${packed?.filename ?? 'nothing'}, not vidtk-${version}.tgz`);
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

async function fetchState(tarball: Artifact, version: string): Promise<RegistryState> {
  const response = await fetch(`https://registry.npmjs.org/vidtk/${version}`, {
    signal: AbortSignal.timeout(30_000),
  });
  const body: unknown = response.status === 200 ? await response.json() : undefined;
  return registryState(response.status, body, tarball);
}

/** The registry's `latest` dist-tag for vidtk, or undefined before its first publish. */
async function fetchLatest(): Promise<string | undefined> {
  const response = await fetch('https://registry.npmjs.org/-/package/vidtk/dist-tags', {
    signal: AbortSignal.timeout(30_000),
  });
  if (response.status === 404) {
    return undefined;
  }
  if (response.status !== 200) {
    throw new Error(`the registry answered ${response.status} for vidtk's dist-tags`);
  }
  return ((await response.json()) as { latest?: string }).latest;
}

const POLLS = 10;
const POLL_EVERY_MS = 30_000;

async function publishNpm(dir: string): Promise<void> {
  const { manifest, tarball } = verifiedTarball(dir);
  const state = await fetchState(tarball, manifest.version);
  process.stdout.write(`npm: vidtk@${manifest.version} is ${state}\n`);
  if (state === 'conflicting') {
    throw new Error(
      `npm already has vidtk@${manifest.version} with other bytes; never replace them`,
    );
  }
  if (state === 'absent') {
    const tag = distTag(manifest.version, await fetchLatest());
    run('npm', publishArgs(join(dir, tarball.file), tag, true));
  }
  // Bounded: at most POLLS × POLL_EVERY_MS (5 minutes) for the registry to serve it.
  for (let poll = 1; ; poll++) {
    if ((await fetchState(tarball, manifest.version)) === 'identical') {
      break;
    }
    if (poll === POLLS) {
      throw new Error(`npm does not serve vidtk@${manifest.version} after ${POLLS} polls`);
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
      `vidtk@${manifest.version}`,
    ]);
    const installed = output(join(prefix, 'node_modules', '.bin', 'vidtk'), ['--version']).trim();
    if (installed !== manifest.version) {
      throw new Error(`the installed vidtk reports ${installed}, not ${manifest.version}`);
    }
  } finally {
    rmSync(prefix, { recursive: true, force: true });
  }
  process.stdout.write(`npm: vidtk@${manifest.version} is published, served, and runs\n`);
}

/**
 * The one-time first publish, by the maintainer, of a rehearsal's verified artifact. It
 * publishes only when npm has no such version, and never anything but the manifest's
 * bytes, so the tag's run that follows finds them identical, skips its own publish, and
 * creates the GitHub Release.
 */
async function bootstrap(dir: string): Promise<void> {
  const { manifest, tarball } = verifiedTarball(dir);
  const state = await fetchState(tarball, manifest.version);
  if (state === 'conflicting') {
    throw new Error(`npm already has vidtk@${manifest.version} with other bytes`);
  }
  if (state === 'absent') {
    run('npm', publishArgs(join(dir, tarball.file), distTag(manifest.version, undefined), false));
  }
  process.stdout.write(
    `bootstrap: npm has vidtk@${manifest.version} from ${manifest.commit}; now register the ` +
      `trusted publisher, then push ${manifest.tag} on that commit\n`,
  );
}

function githubRelease(dir: string): void {
  const { manifest, tarball } = verifiedTarball(dir);
  const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8');
  const existing = mkdtempSync(join(tmpdir(), 'vidtk-release-'));
  try {
    let found = true;
    try {
      run('gh', [
        'release',
        'download',
        manifest.tag,
        '--pattern',
        'SHA256SUMS',
        '--dir',
        existing,
      ]);
    } catch {
      found = false;
    }
    if (found) {
      if (readFileSync(join(existing, 'SHA256SUMS'), 'utf8') !== sums) {
        throw new Error(
          `the GitHub Release ${manifest.tag} holds other artifacts; never replace them`,
        );
      }
      process.stdout.write(`github: ${manifest.tag} already holds these artifacts\n`);
      return;
    }
  } finally {
    rmSync(existing, { recursive: true, force: true });
  }
  run('gh', [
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
}

async function main([step, dir]: string[]): Promise<void> {
  if (step === 'plan') {
    planStep();
  } else if (dir === undefined) {
    throw new Error(
      'usage: release plan | package|verify-artifact|publish-npm|github-release|bootstrap <dir>',
    );
  } else if (step === 'package') {
    packageStep(dir);
  } else if (step === 'verify-artifact') {
    const { tarball } = verifiedTarball(dir);
    process.stdout.write(`${tarball.file}: ${tarball.sha256}\n`);
  } else if (step === 'publish-npm') {
    await publishNpm(dir);
  } else if (step === 'github-release') {
    githubRelease(dir);
  } else if (step === 'bootstrap') {
    await bootstrap(dir);
  } else {
    throw new Error(`unknown step ${step ?? '(none)'}`);
  }
}

if (process.argv[1]?.endsWith('release.js')) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    fail('release', error);
  });
}
