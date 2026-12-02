/**
 * `vidtk publish`: put a demo's README images and MP4 where a README can show them, read
 * every file back, and only then write the declaration and the README's embed.
 *
 * Ported from Metabrowser's `devtools/demo_video.py` (#1012) and fdu's `attach_demo`:
 *
 * - `--host release` attaches the files to a tagged release with `gh release upload`,
 *   never `--clobber`. A file already attached with the same bytes is left alone; one of
 *   the same name with other bytes is refused, with the command that removes it.
 *   GitHub's recorded size and SHA-256 digest must match before anything is written. A
 *   draft release takes the files (an immutable release can take them only as a draft),
 *   but gets no declaration: its assets are not public, so a README naming them would
 *   show a broken image. Publish the release, then run this again.
 * - `--host attachments` attaches them to an issue comment (`gh issue comment --attach`,
 *   gh 2.99 or later), where GitHub serves them with their image type, which PyPI's image
 *   proxy requires. Each is downloaded back anonymously, as a reader would get it.
 *   Files the current declaration already names with the same bytes are reused.
 *
 * It never creates, publishes, or deletes a release, and never replaces an asset.
 */

import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { CliError, EXIT_CHECK_FAILED } from '../core/errors.js';
import { writeFileAtomic } from '../core/fsutil.js';
import { NAME_PATTERN, type PublishHost, type PublishSettings } from '../core/settings.js';
import { downloadProblem, releaseAssetProblem } from './compare.js';
import {
  ATTACHMENT_URL,
  type Declaration,
  type DeclaredAsset,
  declarationPath,
  declarationText,
  EXTENSIONS,
  markerName,
  parseDeclaration,
  releaseAssetUrl,
  type Role,
  TAG_PATTERN,
} from './declaration.js';
import type { Download } from './download.js';
import {
  commentWithAttachments,
  currentRepo,
  deleteAssetCommand,
  type Gh,
  readComment,
  readRelease,
  requireAttachSupport,
  uploadToRelease,
} from './gh.js';
import { chooseFallback, describeFile, type FallbackChoice, type LocalFile } from './files.js';
import { embedBlock, type ReadmeUpdate, replaceBlock, requireReplaceable } from './readme.js';

/** gh refuses an attached image over 10 MiB (`maxImageBytes` in gh's attachments package). */
export const ATTACHED_IMAGE_LIMIT = 10 * 1024 * 1024;

export interface PublishRequest {
  /** The repository root; the README and the declaration are relative to it. */
  root: string;
  /** Where the deliveries are, and their file name without its extension. */
  outDir: string;
  stem: string;
  /** The scenario's title, the default alt text; empty when it has none. */
  title: string;
  settings: PublishSettings;
  /** `video.gif.max_bytes`, which an `auto` fallback holds the GIF to. */
  gifBudget: number | null;
  /** `--release`: the tag whose release hosts the files. */
  release: string | null;
}

export interface PublishDeps {
  gh: Gh;
  download: Download;
  onProgress?: (message: string) => void;
}

export interface PublishedAsset extends DeclaredAsset {
  role: Role;
  /** `uploaded` now, `present` on the release already, or `reused` from an attachment. */
  action: 'uploaded' | 'present' | 'reused';
}

export interface PublishResult {
  host: PublishHost;
  repo: string;
  release: string | null;
  issue: number | null;
  assets: PublishedAsset[];
  fallback: Omit<FallbackChoice, 'warning'>;
  /** True when the release is a draft: the files are attached, nothing is written. */
  draft: boolean;
  /** The declaration's path, relative to the root, and whether its text changed. */
  declaration: { path: string; status: 'written' | 'unchanged' } | null;
  readme: { path: string; status: ReadmeUpdate } | null;
  /** The marker name, and the README block it encloses, which `no-markers` leaves to the author. */
  marker: string;
  embed: string;
  warnings: string[];
}

/** What a publish will do, known without the network; `--dry-run` prints it. */
export interface PublishPlan {
  name: string;
  alt: string;
  marker: string;
  declarationPath: string;
  readmeText: string;
  fallback: FallbackChoice;
  files: LocalFile[];
  timeoutMs: number;
}
type Plan = PublishPlan;

/** Everything that can be refused without the network, refused before any upload. */
export function planPublish(request: PublishRequest): Plan {
  const s = request.settings;
  const name = s.name ?? request.stem;
  if (!NAME_PATTERN.test(name)) {
    throw new CliError(
      `"${name}" cannot name a release asset: set publish.name to letters, digits, ., _, and -`,
    );
  }
  const alt = s.alt ?? request.title.trim();
  if (alt === '') {
    throw new CliError('the image needs alt text: give the scenario a title, or set publish.alt');
  }
  const marker = markerName(s.marker, name);
  if (!/^[A-Za-z0-9][A-Za-z0-9:._-]*$/.test(marker)) {
    throw new CliError(`publish.marker gives "${marker}", which is not a marker name`);
  }
  if (s.host === 'release') {
    if (request.release === null) {
      throw new CliError('--host release needs --release <tag>, the release to attach to');
    }
    if (!TAG_PATTERN.test(request.release)) {
      throw new CliError(`--release takes a tag such as v1.0.0, not "${request.release}"`);
    }
  } else {
    if (request.release !== null) {
      throw new CliError(
        '--release is for --host release; attachments belong to an issue, named by --issue',
      );
    }
    if (s.issue === null) {
      throw new CliError(
        '--host attachments needs --issue <number>, the issue whose comment holds the files',
      );
    }
  }
  let readmeText: string;
  try {
    readmeText = readFileSync(join(request.root, s.readme), 'utf8');
  } catch {
    throw new CliError(`cannot read ${s.readme} (publish.readme), the README the demo goes in`);
  }
  requireReplaceable(readmeText, marker, s.readme);
  const at = (role: Role): string => join(request.outDir, `${request.stem}${EXTENSIONS[role]}`);
  const shown = (role: Role): string => relative(request.root, at(role));
  const fallback = chooseFallback(s.fallback, at('gif'), request.gifBudget, shown('gif'));
  const roles: Role[] = [
    'still',
    'webp',
    ...(fallback.role === 'gif' ? ['gif' as const] : []),
    'video',
  ];
  const files = roles.map((role) =>
    describeFile(role, at(role), `${name}${EXTENSIONS[role]}`, shown(role)),
  );
  if (s.host === 'attachments') {
    for (const file of files.filter((f) => f.role !== 'video')) {
      if (file.size > ATTACHED_IMAGE_LIMIT) {
        throw new CliError(
          `${file.shown} is ${file.size} bytes, over the ${ATTACHED_IMAGE_LIMIT} (10 MiB) GitHub ` +
            'takes for an attached image: lower its frame rate or width, or publish to a release',
        );
      }
    }
  }
  return {
    name,
    alt,
    marker,
    declarationPath: declarationPath(s.declaration, name),
    readmeText,
    fallback,
    files,
    timeoutMs: s.timeout * 1000,
  };
}

/** Copy files into a fresh directory under their asset names, run `use`, then remove it. */
async function staged<T>(files: LocalFile[], use: (dir: string) => Promise<T> | T): Promise<T> {
  // Only this command reads the copies, and a rerun makes them again.
  const dir = mkdtempSync(join(tmpdir(), 'vidtk-publish-'));
  try {
    for (const file of files) {
      copyFileSync(file.path, join(dir, file.name));
    }
    return await use(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const declared = (file: LocalFile, url: string): DeclaredAsset => ({
  name: file.name,
  url,
  size: file.size,
  sha256: file.sha256,
});

async function toRelease(
  request: PublishRequest,
  p: Plan,
  repo: string,
  deps: PublishDeps,
): Promise<{ assets: PublishedAsset[]; draft: boolean }> {
  const tag = request.release!;
  deps.onProgress?.(`reading release ${tag} of ${repo}`);
  const release = readRelease(deps.gh, repo, tag, p.timeoutMs);
  const held = new Map(release.assets.map((asset) => [asset.name, asset]));
  const missing: LocalFile[] = [];
  for (const file of p.files) {
    const asset = held.get(file.name);
    if (asset === undefined) {
      missing.push(file);
    } else if (releaseAssetProblem(file, asset) !== null) {
      const what =
        asset.state === 'uploaded'
          ? 'with other bytes'
          : `from an upload that did not finish (state ${asset.state})`;
      throw new CliError(
        `${tag} already holds ${file.name} ${what}, and publish never replaces an asset. ` +
          `To replace it, run \`${deleteAssetCommand(repo, tag, file.name)}\`, then publish again`,
      );
    }
  }
  if (missing.length > 0 && release.isImmutable && !release.isDraft) {
    throw new CliError(
      `${tag} is published and immutable, so no asset can be added to it: attach the demo to ` +
        "a release's draft before publishing it, or choose a mutable release",
    );
  }
  // With nothing to upload, the first read already holds every file's size and digest.
  let after = release;
  if (missing.length > 0) {
    deps.onProgress?.(`uploading ${missing.map((f) => f.name).join(', ')} to ${tag}`);
    await staged(missing, (dir) => {
      uploadToRelease(
        deps.gh,
        repo,
        tag,
        missing.map((f) => join(dir, f.name)),
        p.timeoutMs,
      );
    });
    deps.onProgress?.(`reading ${tag} back`);
    after = readRelease(deps.gh, repo, tag, p.timeoutMs);
  }
  const now = new Map(after.assets.map((asset) => [asset.name, asset]));
  const problems = p.files.flatMap((file) => releaseAssetProblem(file, now.get(file.name)) ?? []);
  if (problems.length > 0) {
    throw new CliError(
      `after the upload, ${tag} does not hold the files: ${problems.join('; ')}`,
      EXIT_CHECK_FAILED,
    );
  }
  return {
    draft: after.isDraft,
    assets: p.files.map((file) => ({
      role: file.role,
      ...declared(file, releaseAssetUrl(repo, tag, file.name)),
      action: missing.includes(file) ? 'uploaded' : 'present',
    })),
  };
}

/** The current declaration, when it is one this host's files can be reused from. */
function priorAttachments(root: string, path: string): Declaration | null {
  const file = join(root, path);
  if (!existsSync(file)) {
    return null;
  }
  try {
    const prior = parseDeclaration(readFileSync(file, 'utf8'), path);
    return prior.host === 'attachments' ? prior : null;
  } catch {
    return null; // a broken declaration is replaced, not reused
  }
}

async function toAttachments(
  request: PublishRequest,
  p: Plan,
  repo: string,
  deps: PublishDeps,
): Promise<PublishedAsset[]> {
  const issue = request.settings.issue!;
  const prior = priorAttachments(request.root, p.declarationPath);
  const urls = new Map<LocalFile, { url: string; action: 'uploaded' | 'reused' }>();
  for (const file of p.files) {
    const before = prior?.assets[file.role];
    if (before?.name === file.name && before.sha256 === file.sha256 && before.size === file.size) {
      const got = await deps.download(before.url, file.size, p.timeoutMs);
      if (downloadProblem(file.role, before, got) === null) {
        urls.set(file, { url: before.url, action: 'reused' });
      }
    }
  }
  const missing = p.files.filter((file) => !urls.has(file));
  if (missing.length > 0) {
    deps.onProgress?.(`attaching ${missing.map((f) => f.name).join(', ')} to issue ${issue}`);
    const body = await staged(missing, (dir) => {
      const bodyFile = join(dir, 'comment.md');
      writeFileAtomic(
        bodyFile,
        `Demo files for ${request.settings.readme}, attached by \`vidtk publish\`; ` +
          `${p.declarationPath} names them.\n\n` +
          missing.map((f) => `- [${f.name}](./${f.name})`).join('\n') +
          '\n',
      );
      const id = commentWithAttachments(deps.gh, {
        repo,
        issue,
        bodyFile,
        files: missing.map((f) => `./${f.name}`),
        cwd: dir,
        timeoutMs: p.timeoutMs,
      });
      return readComment(deps.gh, repo, id, p.timeoutMs);
    });
    for (const file of missing) {
      const link = new RegExp(`\\[${file.name.replace(/\./g, '\\.')}\\]\\(<?(\\S+?)>?\\)`).exec(
        body,
      );
      const url = link?.[1];
      if (url === undefined || !ATTACHMENT_URL.test(url)) {
        throw new CliError(
          `the comment on issue ${issue} does not link ${file.name} to an attachment URL; ` +
            'look at the comment, then publish again',
          EXIT_CHECK_FAILED,
        );
      }
      urls.set(file, { url, action: 'uploaded' });
    }
    deps.onProgress?.('reading the attachments back');
    const problems: string[] = [];
    for (const file of missing) {
      const url = urls.get(file)!.url;
      const got = await deps.download(url, file.size, p.timeoutMs);
      const problem = downloadProblem(file.role, declared(file, url), got);
      if (problem !== null) {
        problems.push(problem);
      }
    }
    if (problems.length > 0) {
      throw new CliError(
        `after the upload, the attachments are not the files: ${problems.join('; ')}`,
        EXIT_CHECK_FAILED,
      );
    }
  }
  return p.files.map((file) => {
    const { url, action } = urls.get(file)!;
    return { role: file.role, ...declared(file, url), action };
  });
}

/** Publish the demo; see the module comment. The engine prints nothing. */
export async function publishDemo(
  request: PublishRequest,
  deps: PublishDeps,
): Promise<PublishResult> {
  const s = request.settings;
  const p = planPublish(request);
  if (s.host === 'attachments') {
    requireAttachSupport(deps.gh, p.timeoutMs);
  }
  const repo = s.repo ?? currentRepo(deps.gh, p.timeoutMs);
  let assets: PublishedAsset[];
  let draft = false;
  if (s.host === 'release') {
    ({ assets, draft } = await toRelease(request, p, repo, deps));
  } else {
    assets = await toAttachments(request, p, repo, deps);
  }
  const byRole = (role: Role): DeclaredAsset | undefined => {
    const found = assets.find((a) => a.role === role);
    return found && { name: found.name, url: found.url, size: found.size, sha256: found.sha256 };
  };
  const gif = byRole('gif');
  const common = {
    repo,
    readme: s.readme,
    marker: p.marker,
    fallback: p.fallback.role,
    assets: {
      still: byRole('still')!,
      webp: byRole('webp')!,
      ...(gif === undefined ? {} : { gif }),
      video: byRole('video')!,
    },
  };
  const declaration: Declaration =
    s.host === 'release'
      ? { host: 'release', release: request.release!, ...common }
      : { host: 'attachments', issue: s.issue!, ...common };
  const text = declarationText(declaration);
  parseDeclaration(text, p.declarationPath); // what is written must read back
  const embed = embedBlock(declaration, { alt: p.alt, width: s.width, linkText: s.link_text });
  const result: PublishResult = {
    host: s.host,
    repo,
    release: request.release,
    issue: s.host === 'attachments' ? s.issue : null,
    assets,
    fallback: { role: p.fallback.role, reason: p.fallback.reason },
    draft,
    declaration: null,
    readme: null,
    marker: p.marker,
    embed,
    warnings: p.fallback.warning === null ? [] : [p.fallback.warning],
  };
  if (draft) {
    return result;
  }
  const declarationFile = join(request.root, p.declarationPath);
  const before = existsSync(declarationFile) ? readFileSync(declarationFile, 'utf8') : null;
  if (before !== text) {
    writeFileAtomic(declarationFile, text);
  }
  result.declaration = {
    path: p.declarationPath,
    status: before === text ? 'unchanged' : 'written',
  };
  // Read the README again: an upload can take minutes, and the author may have edited it.
  const readmeFile = join(request.root, s.readme);
  const replaced = replaceBlock(readFileSync(readmeFile, 'utf8'), p.marker, embed, s.readme);
  if (replaced.status === 'updated') {
    writeFileAtomic(readmeFile, replaced.text);
  }
  result.readme = { path: s.readme, status: replaced.status };
  return result;
}
