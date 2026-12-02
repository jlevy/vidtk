/**
 * `vidtk check`: whether a repository's README and its declared delivery sets agree, and
 * whether a host serves a set whole.
 *
 * - With no `--manifest`, the committed declarations (`publish.declaration`): each is well
 *   formed; the README embeds exactly its set, by the set's URLs under its base URL, and
 *   links the MP4 once, with no other reference to the demo's files a reader can see
 *   (HTML comments and fenced code do not count); every demo block in the README has a
 *   declaration; and Git tracks no demo media. This needs no network, for a lint.
 * - With a base URL, or `--remote`, each set is also read from its host (`remote.ts`):
 *   every file, all or none, by size and SHA-256.
 * - With `--manifest`, the named manifests or declarations only, read from the host: the step
 *   between uploading a prepared set and pointing the README at it.
 *
 * Ported from Metabrowser's `devtools/demo_video.py check` (#1012) and fdu's `demo_check`,
 * without their host lookups: the host is whatever serves the base URL.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { posix, resolve } from 'node:path';
import { CliError } from '../core/errors.js';
import { isNotFound } from '../core/fsutil.js';
import type { PublishSettings } from '../core/settings.js';
import type { Download } from './download.js';
import { trackedFiles } from './git.js';
import {
  demoName,
  EXTENSIONS,
  markerName,
  parseSetFile,
  type SetFile,
  setMembers,
} from './manifest.js';
import { markerComments, markersIn, readmeProblems } from './readme.js';
import { checkRemote, type RemoteResult } from './remote.js';

export interface CheckRequest {
  root: string;
  settings: PublishSettings;
  /** Manifests to read from their host, relative to the root or absolute; null checks the committed declarations. */
  sets: string[] | null;
  /** The base URL to read sets from; null is each declaration's own. */
  baseUrl: string | null;
  /** Read each set from its host. */
  remote: boolean;
}

export interface CheckDeps {
  download: Download;
  onProgress?: (message: string) => void;
}

export interface CheckResult {
  ok: boolean;
  /** The manifests and declarations checked, relative to the root. */
  checked: string[];
  remote: (RemoteResult & { path: string })[];
  problems: string[];
  notes: string[];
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
    return readFileSync(resolve(root, path), 'utf8');
  } catch (error) {
    if (isNotFound(error)) {
      return null;
    }
    throw error;
  }
}

/** Every set file that parses, with its demo name; a problem for each one that does not. */
function readSets(root: string, paths: string[], problems: string[]): [string, SetFile, string][] {
  const sets: [string, SetFile, string][] = [];
  for (const path of paths) {
    const text = readText(root, path);
    if (text === null) {
      problems.push(`${path} does not exist: name a manifest prepare wrote, or a declaration`);
      continue;
    }
    try {
      const parsed = parseSetFile(text, path);
      sets.push([path, parsed, demoName(parsed.manifest)!]);
    } catch (error) {
      if (!(error instanceof CliError)) {
        throw error;
      }
      problems.push(error.message);
    }
  }
  return sets;
}

/** Check the sets; see the module comment. The engine prints nothing. */
export async function checkSets(request: CheckRequest, deps: CheckDeps): Promise<CheckResult> {
  const { root, settings } = request;
  const problems: string[] = [];
  const notes: string[] = [];
  const committed = request.sets === null;
  const paths = request.sets ?? findDeclarations(root, settings.declaration);
  const sets = readSets(root, paths, problems);

  if (committed) {
    const readme = readText(root, settings.readme);
    for (const [path, parsed, demo] of sets) {
      if (parsed.baseUrl === null) {
        problems.push(
          `${path} is a manifest, not a declaration: it has no base_url, so the README cannot ` +
            'embed it. Write the declaration with vidtk embed --write',
        );
        continue;
      }
      if (readme === null) {
        problems.push(`${settings.readme} (publish.readme) cannot be read`);
        continue;
      }
      problems.push(
        ...readmeProblems(
          readme,
          {
            manifest: parsed.manifest,
            baseUrl: parsed.baseUrl,
            marker: markerName(settings.marker, demo),
          },
          settings.readme,
          path,
        ),
      );
    }
    const pattern = templatePattern(settings.marker);
    const declared = new Set(sets.map(([, , demo]) => markerName(settings.marker, demo)));
    for (const marker of readme === null ? [] : markersIn(readme)) {
      if (pattern.test(marker) && !declared.has(marker)) {
        problems.push(
          `${settings.readme} has a ${markerComments(marker).begin} block, but no declaration ` +
            `(${settings.declaration}) names it: run vidtk embed --write, or remove the block`,
        );
      }
    }
    if (sets.length > 0) {
      const tracked = trackedFiles(root);
      for (const [path, parsed, demo] of sets) {
        const extensions = Object.values(EXTENSIONS).map(escapeRegex).join('|');
        const media = new RegExp(`^${escapeRegex(demo)}(?:-[0-9a-f]{8,64})?(?:${extensions})$`);
        const names = new Set(setMembers(parsed.manifest.assets).map(([, asset]) => asset.name));
        for (const file of tracked) {
          const base = posix.basename(file);
          if (names.has(base) || media.test(base)) {
            problems.push(
              `${file} is tracked by Git, but ${path} serves the demo from its host: keep demo ` +
                `media out of the repository (\`git rm --cached ${file}\`)`,
            );
          }
        }
      }
    }
  }

  const remote: CheckResult['remote'] = [];
  if (request.remote || request.baseUrl !== null || !committed) {
    for (const [path, parsed, demo] of sets) {
      const base = request.baseUrl ?? parsed.baseUrl;
      if (base === null) {
        problems.push(
          `${path} is a manifest with no base URL: name where it is served (vidtk check <base-url> --manifest ${path})`,
        );
        continue;
      }
      const result = await checkRemote(demo, parsed.manifest, base, {
        download: deps.download,
        timeoutMs: settings.timeout * 1000,
        ...(deps.onProgress === undefined ? {} : { onProgress: deps.onProgress }),
      });
      remote.push({ path, ...result });
      problems.push(...result.problems.map((p) => `${path}: ${p}`));
      notes.push(...result.notes.map((n) => `${path}: ${n}`));
    }
  }
  return {
    ok: problems.length === 0,
    checked: sets.map(([path]) => path),
    remote,
    problems,
    notes,
  };
}
