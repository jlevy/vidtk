/**
 * `vidtk check`: whether a repository's README and its declared demos agree.
 *
 * Offline, for a repository's lint: each declaration is well formed; its README embeds
 * exactly the declared images by their tagged URLs and links the declared MP4 (embeds in
 * HTML comments or fenced code do not count); every demo block in the README has a
 * declaration; and Git tracks no demo media. With `online`, the host is read too: the
 * release is published, not a draft, and holds every declared asset with its size and
 * digest, or each attachment downloads with its type, size, and digest.
 *
 * Ported from Metabrowser's `devtools/demo_video.py check` (#1012) and fdu's `demo_check`.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix } from 'node:path';
import { CliError } from '../core/errors.js';
import type { PublishSettings } from '../core/settings.js';
import { downloadProblem, releaseAssetProblem } from './compare.js';
import { type Declaration, declaredAssets, parseDeclaration } from './declaration.js';
import type { Download } from './download.js';
import { type Gh, GhCommandError, readRelease } from './gh.js';
import { trackedFiles } from './git.js';
import { markerComments, markersIn, readmeProblems } from './readme.js';

export interface CheckRequest {
  root: string;
  /** For finding declarations and blocks: `declaration`, `readme`, `marker`, `timeout`. */
  settings: PublishSettings;
  /** Declarations to check, relative to the root; null finds every one. */
  paths: string[] | null;
  /** Also read each declared host. */
  online: boolean;
}

export interface CheckDeps {
  gh: Gh;
  download: Download;
  onProgress?: (message: string) => void;
}

export interface CheckResult {
  ok: boolean;
  online: boolean;
  /** The declarations checked, relative to the root. */
  declarations: string[];
  problems: string[];
}

const NAME_GROUP = '[A-Za-z0-9][A-Za-z0-9._-]*';
const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A setting with `{name}` as a pattern matching any name. */
const templatePattern = (template: string): RegExp =>
  new RegExp(`^${template.split('{name}').map(escapeRegex).join(NAME_GROUP)}$`);

/** Every declaration the `publish.declaration` setting can name, relative to the root. */
export function findDeclarations(root: string, template: string): string[] {
  if (!template.includes('{name}')) {
    return existsSync(posix.join(root, template)) ? [template] : [];
  }
  const dir = posix.dirname(template);
  const pattern = templatePattern(posix.basename(template));
  const full = posix.join(root, dir);
  if (!existsSync(full)) {
    return [];
  }
  return readdirSync(full, { withFileTypes: true })
    .filter((entry) => entry.isFile() && pattern.test(entry.name))
    .map((entry) => (dir === '.' ? entry.name : `${dir}/${entry.name}`))
    .sort();
}

function readText(root: string, path: string): string | null {
  try {
    return readFileSync(posix.join(root, path), 'utf8');
  } catch {
    return null;
  }
}

async function hostProblems(
  path: string,
  declaration: Declaration,
  timeoutMs: number,
  deps: CheckDeps,
): Promise<string[]> {
  if (declaration.host === 'release') {
    const tag = declaration.release;
    deps.onProgress?.(`reading release ${tag} of ${declaration.repo}`);
    let release;
    try {
      release = readRelease(deps.gh, declaration.repo, tag, timeoutMs);
    } catch (error) {
      if (error instanceof GhCommandError) {
        return [`${path}: ${error.message}`];
      }
      throw error;
    }
    const held = new Map(release.assets.map((asset) => [asset.name, asset]));
    const problems = declaredAssets(declaration).flatMap(
      ([, asset]) => releaseAssetProblem(asset, held.get(asset.name)) ?? [],
    );
    return [
      ...(release.isDraft
        ? [`${path}: ${tag} is a draft, so its assets are not public: publish the release`]
        : []),
      ...problems.map((problem) => `${path}: ${tag}: ${problem}`),
    ];
  }
  const problems: string[] = [];
  for (const [role, asset] of declaredAssets(declaration)) {
    deps.onProgress?.(`downloading ${asset.url}`);
    try {
      const got = await deps.download(asset.url, asset.size, timeoutMs);
      const problem = downloadProblem(role, asset, got);
      if (problem !== null) {
        problems.push(`${path}: ${problem}`);
      }
    } catch (error) {
      problems.push(`${path}: cannot download ${asset.url}: ${(error as Error).message}`);
    }
  }
  return problems;
}

/** Check the declared demos; see the module comment. The engine prints nothing. */
export async function checkDemos(request: CheckRequest, deps: CheckDeps): Promise<CheckResult> {
  const { root, settings } = request;
  const paths = request.paths ?? findDeclarations(root, settings.declaration);
  const problems: string[] = [];
  const declarations: [string, Declaration][] = [];
  for (const path of paths) {
    const text = readText(root, path);
    if (text === null) {
      problems.push(`cannot read ${path}`);
      continue;
    }
    try {
      declarations.push([path, parseDeclaration(text, path)]);
    } catch (error) {
      if (!(error instanceof CliError)) {
        throw error;
      }
      problems.push(error.message);
    }
  }
  for (const [path, declaration] of declarations) {
    const readme = readText(root, declaration.readme);
    if (readme === null) {
      problems.push(`${path} names ${declaration.readme}, which cannot be read`);
    } else {
      problems.push(...readmeProblems(readme, declaration, path));
    }
  }
  if (request.paths === null) {
    const readme = readText(root, settings.readme);
    const pattern = templatePattern(settings.marker);
    const declared = new Set(
      declarations.filter(([, d]) => d.readme === settings.readme).map(([, d]) => d.marker),
    );
    for (const marker of readme === null ? [] : markersIn(readme)) {
      if (pattern.test(marker) && !declared.has(marker)) {
        problems.push(
          `${settings.readme} has a ${markerComments(marker).begin} block, but no declaration ` +
            `(${settings.declaration}) names it: publish the demo, or remove the block`,
        );
      }
    }
  }
  if (declarations.length > 0) {
    const tracked = trackedFiles(root);
    for (const [path, declaration] of declarations) {
      const names = new Set(declaredAssets(declaration).map(([, asset]) => asset.name));
      for (const file of tracked.filter((f) => names.has(posix.basename(f)))) {
        problems.push(
          `${file} is tracked by Git, but ${path} hosts it on ${declaration.host === 'release' ? 'a release' : 'an issue'}: ` +
            `keep demo media out of the repository (\`git rm --cached ${file}\`)`,
        );
      }
    }
  }
  if (request.online) {
    for (const [path, declaration] of declarations) {
      problems.push(...(await hostProblems(path, declaration, settings.timeout * 1000, deps)));
    }
  }
  return {
    ok: problems.length === 0,
    online: request.online,
    declarations: declarations.map(([path]) => path),
    problems,
  };
}
