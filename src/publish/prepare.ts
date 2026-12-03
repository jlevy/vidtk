/**
 * `vidtk prepare`: copy a demo's deliveries into a delivery set, `<demo>-<set id>.<ext>`,
 * with its manifest, `<demo>-<set id>.json` (see `manifest.ts`), and say how to publish
 * it. Nothing here talks to a host: the next steps are commands for the caller to run.
 *
 * Each member must be the bytes `make` delivered, as its render receipt records. The set
 * goes in `<out>/sets/`. Preparing the same bytes again writes nothing; a file already
 * there under a set name with other bytes is refused, never replaced.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { CliError } from '../core/errors.js';
import { writeFileAtomic } from '../core/fsutil.js';
import { NAME_PATTERN, type PublishSettings } from '../core/settings.js';
import { deliverySet, describeFile, type FallbackChoice, type LocalFile } from './files.js';
import {
  declarationPath,
  isBaseUrl,
  type Manifest,
  manifestName,
  manifestText,
  memberName,
  type Role,
  ROLES,
  setId,
} from './manifest.js';

/** Where the caller will serve the set, when they said. */
export interface SetLocation {
  /** The URL each member's name is appended to, ending in `/`. */
  baseUrl: string;
  /** An opaque label the declaration keeps, such as a release tag. */
  release: string | null;
  /** Set when the base URL is a GitHub release's download URL. */
  github: { repo: string; tag: string } | null;
}

/** A GitHub release's download URL, whose files the release's assets are. */
export const githubReleaseBase = (repo: string, tag: string): string =>
  `https://github.com/${repo}/releases/download/${tag}/`;

const RELEASE_URL =
  /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/releases\/(?:tag|download)\/([^/\s?#]+)\/?$/;

/**
 * The location a GitHub release URL (its page or its download URL) names, or null. A tag
 * whose download URL a README could not carry, one with a quote or a bracket, names none.
 */
export function githubLocation(url: string): SetLocation | null {
  const match = RELEASE_URL.exec(url);
  if (match === null) {
    return null;
  }
  const [, repo, tag] = match as unknown as [string, string, string];
  const baseUrl = githubReleaseBase(repo, tag);
  return isBaseUrl(baseUrl) ? { baseUrl, release: tag, github: { repo, tag } } : null;
}

export interface PrepareRequest {
  /** Where `make` wrote the deliveries; the set goes in its `sets/`. */
  outDir: string;
  stem: string;
  settings: PublishSettings;
  /** `video.gif.max_bytes`, which an `auto` fallback holds the GIF to. */
  gifBudget: number | null;
  location: SetLocation | null;
  /** The scenario as the caller named it, for the embed command. */
  scenario: string;
  /** How messages and commands name a path: relative to where the caller runs them. */
  shown: (path: string) => string;
}

export interface PreparedMember {
  role: Role | 'manifest';
  name: string;
  /** As `shown` names it. */
  path: string;
  size: number;
  sha256: string;
  action: 'written' | 'unchanged';
}

/**
 * One step of publishing the set, as a command for the caller to run, never run here. Each
 * vidtk command names the scenario with `--settings`, so it reads the `publish.*` settings
 * the set was prepared with.
 */
export interface NextStep {
  step: 'upload' | 'check-and-embed' | 'commit' | 'list-unreferenced' | 'prune';
  /** A shell command, or null when the step depends on the host. */
  command: string | null;
  what: string;
}

export interface PrepareResult {
  name: string;
  set: string;
  /** The set's directory, and its manifest, as `shown` names them. */
  dir: string;
  manifest: string;
  members: PreparedMember[];
  fallback: Omit<FallbackChoice, 'warning'>;
  location: SetLocation | null;
  declaration: string;
  next: NextStep[];
  warnings: string[];
}

/**
 * Write `from`'s bytes to `to` unless `to` already holds them; refuse other bytes. The
 * bytes written are the ones the set id hashed, checked again here, and they land whole
 * or not at all, so a set's file never holds anything but its manifest's bytes.
 */
function place(from: LocalFile, to: string, shown: string): 'written' | 'unchanged' {
  const bytes = readFileSync(from.path);
  if (createHash('sha256').update(bytes).digest('hex') !== from.sha256) {
    throw new CliError(`${from.shown} changed while it was prepared: run vidtk prepare again`);
  }
  if (existsSync(to)) {
    if (readFileSync(to).equals(bytes)) {
      return 'unchanged';
    }
    throw new CliError(
      `${shown} already exists with other bytes; a set's names are never reused, so remove it ` +
        'only if nothing has published it',
    );
  }
  writeFileAtomic(to, bytes);
  return 'written';
}

const quote = (text: string): string =>
  /^[\w@%+=:,./-]+$/.test(text) ? text : `'${text.replaceAll("'", "'\\''")}'`;

/** The commands that publish the set; see `NextStep`. */
function nextSteps(
  request: PrepareRequest,
  name: string,
  set: string,
  files: string[],
  manifest: string,
  declaration: string,
): NextStep[] {
  const { location, settings } = request;
  const withSettings = ` --settings ${quote(request.scenario)}`;
  const base = location?.baseUrl ?? '<base-url>';
  const github = location?.github ?? null;
  const repoFlag = github === null ? '' : ` --repo ${github.repo}`;
  const upload: NextStep =
    github === null
      ? {
          step: 'upload',
          command: null,
          what: `put each file where ${base}<name> serves it: ${files.join(', ')}`,
        }
      : {
          step: 'upload',
          command: `gh release upload ${quote(github.tag)} ${files.map(quote).join(' ')}${repoFlag}`,
          what: 'attach the files to the release; their names are new, so no --clobber',
        };
  const listing =
    github === null
      ? `vidtk referenced ${quote(settings.readme)} --unreferenced ${quote(request.shown(join(request.outDir, 'sets')))}${withSettings}`
      : `gh release view ${quote(github.tag)}${repoFlag} --json assets --jq '.assets[].name' | vidtk referenced ${quote(settings.readme)} --unreferenced -${withSettings}`;
  return [
    upload,
    {
      step: 'check-and-embed',
      command:
        `vidtk check ${quote(base)} --manifest ${quote(manifest)}${withSettings} && ` +
        `vidtk embed ${quote(base)} --manifest ${quote(manifest)} --write${withSettings}` +
        (location?.release ? ` --release ${quote(location.release)}` : ''),
      what:
        'read every file back from the host, all or none, by size and SHA-256; only if that ' +
        `passes, point ${settings.readme} at the set and write ${declaration}`,
    },
    {
      step: 'commit',
      command: `git add ${quote(settings.readme)} ${quote(declaration)} && git commit -m ${quote(`Show demo set ${name}-${set}`)}`,
      what: 'commit the README and the declaration together',
    },
    {
      step: 'list-unreferenced',
      command: listing,
      what:
        'later, once that commit is pushed: list the files no README names; name every README ' +
        'that keeps a set, an open branch’s too, in this one command',
    },
    github === null
      ? {
          step: 'prune',
          command: null,
          what: 'delete each file the list names from the host',
        }
      : {
          step: 'prune',
          command: `gh release delete-asset ${quote(github.tag)} <name>${repoFlag} --yes`,
          what: 'for each name the list prints',
        },
  ];
}

/** Prepare the set; see the module comment. The engine prints nothing. */
export function prepareSet(request: PrepareRequest): PrepareResult {
  const s = request.settings;
  const name = s.name ?? request.stem;
  if (!NAME_PATTERN.test(name)) {
    throw new CliError(
      `"${name}" cannot name a set's files: set publish.name to letters, digits, ., _, and -`,
    );
  }
  const { members, fallback } = deliverySet(
    request.outDir,
    request.stem,
    { fallback: s.fallback, gifBudget: request.gifBudget },
    request.shown,
  );
  const files = members.map((m) => describeFile(m.role, m.path, basename(m.path), m.shown));
  const byRole = new Map(files.map((file) => [file.role, file]));
  const ordered = ROLES.flatMap((role) => {
    const file = byRole.get(role);
    return file === undefined ? [] : [file];
  });
  const set = setId(
    ordered.map((file) => file.sha256),
    s.set_id_length,
  );
  const dir = join(request.outDir, 'sets');
  mkdirSync(dir, { recursive: true });
  const prepared: PreparedMember[] = ordered.map((file) => {
    const target = join(dir, memberName(name, set, file.role));
    const shown = request.shown(target);
    return {
      role: file.role,
      name: memberName(name, set, file.role),
      path: shown,
      size: file.size,
      sha256: file.sha256,
      action: place(file, target, shown),
    };
  });
  const manifest: Manifest = {
    set,
    assets: Object.fromEntries(
      prepared.map((m) => [m.role, { name: m.name, size: m.size, sha256: m.sha256 }]),
    ) as Manifest['assets'],
  };
  const text = manifestText(manifest);
  const manifestPath = join(dir, manifestName(name, set));
  const before = existsSync(manifestPath) ? readFileSync(manifestPath, 'utf8') : null;
  if (before !== null && before !== text) {
    throw new CliError(
      `${request.shown(manifestPath)} already exists with other text; a set's names are never reused`,
    );
  }
  if (before === null) {
    writeFileAtomic(manifestPath, text);
  }
  const bytes = Buffer.from(text);
  prepared.push({
    role: 'manifest',
    name: manifestName(name, set),
    path: request.shown(manifestPath),
    size: bytes.length,
    sha256: createHash('sha256').update(bytes).digest('hex'),
    action: before === null ? 'written' : 'unchanged',
  });
  const declaration = declarationPath(s.declaration, name);
  return {
    name,
    set,
    dir: request.shown(dir),
    manifest: request.shown(manifestPath),
    members: prepared,
    fallback: { role: fallback.role, reason: fallback.reason },
    location: request.location,
    declaration,
    next: nextSteps(
      request,
      name,
      set,
      prepared.map((m) => m.path),
      request.shown(manifestPath),
      declaration,
    ),
    warnings: fallback.warning === null ? [] : [fallback.warning],
  };
}
