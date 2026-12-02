/**
 * The agent skill: `skills/vidtk/` in the package, printed by `vidtk skill` and installed
 * by `vidtk skill install` into the directories agents scan for skills.
 *
 * An install writes the bundle to both `.agents/skills/vidtk/` (the portable location
 * Codex, Gemini CLI, Cursor, and others read) and `.claude/skills/vidtk/` (Claude Code),
 * under the project directory or, with `--user`, the home directory. Each installed
 * SKILL.md carries an ownership line naming the vidtk version that wrote it. An install:
 *
 * - replaces only a bundle vidtk wrote, and refuses one without the line (the user's own)
 *   or one a newer vidtk wrote;
 * - builds the new bundle beside the old one and swaps it in by rename, so an agent never
 *   reads half a bundle, and restores the old one if the swap fails;
 * - refuses a target whose `.agents`, `.claude`, `skills`, or bundle directory is a
 *   symbolic link, so it never writes outside the directory it was pointed at;
 * - is idempotent: a second install of the same version changes no byte.
 */

import { randomBytes } from 'node:crypto';
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { CliError } from './errors.js';
import { VERSION } from './package.js';
import { SKILL_DIR } from './paths.js';

export const SKILL_NAME = 'vidtk';

/** The agent directories a bundle is installed under, relative to the scope's root. */
export const SKILL_ROOTS: readonly string[] = ['.agents/skills', '.claude/skills'];

const OWNER_LINE = /^<!-- Installed by `vidtk skill install` \(vidtk ([^)]+)\)\..*-->$/m;

/** The ownership line an installed SKILL.md carries after its front matter. */
export function ownerLine(version: string = VERSION): string {
  return `<!-- Installed by \`vidtk skill install\` (vidtk ${version}). It replaces this bundle on the next install. -->`;
}

/** The packaged bundle: each file's path within the bundle and its bytes. */
export function bundleFiles(dir: string = SKILL_DIR): Map<string, string> {
  const files = new Map<string, string>();
  const walk = (sub: string): void => {
    for (const entry of readdirSync(join(dir, sub), { withFileTypes: true })) {
      const path = sub ? `${sub}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        files.set(path, readFileSync(join(dir, path), 'utf8'));
      } else {
        throw new CliError(`skill bundle: ${path} is neither a file nor a directory`);
      }
    }
  };
  walk('');
  if (!files.has('SKILL.md')) {
    throw new CliError('skill bundle has no SKILL.md');
  }
  return files;
}

/** SKILL.md with the ownership line inserted after its front matter. */
export function withOwnerLine(skill: string, version: string = VERSION): string {
  const match = /^---\n[\s\S]*?\n---\n/.exec(skill);
  if (!match) {
    throw new CliError('SKILL.md has no front matter');
  }
  return `${match[0]}${ownerLine(version)}\n${skill.slice(match[0].length)}`;
}

/** Compare two dotted versions numerically; a prerelease suffix is ignored. */
function compareVersions(a: string, b: string): number {
  const parts = (v: string): number[] => v.split('-')[0]!.split('.').map(Number);
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) {
      return d;
    }
  }
  return 0;
}

export type InstallAction = 'created' | 'updated' | 'unchanged' | 'would create' | 'would update';

export interface InstallTarget {
  /** The bundle directory, relative to the scope's root. */
  path: string;
  action: InstallAction;
}

export interface InstallResult {
  scope: 'project' | 'user';
  root: string;
  version: string;
  targets: InstallTarget[];
}

/** Refuse a path component that is a symbolic link, from `root` down to `dir`. */
function assertNoLinks(root: string, dir: string): void {
  let current = root;
  for (const part of relative(root, dir).split('/')) {
    current = join(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) {
      throw new CliError(`refusing to install through a symbolic link: ${current}`);
    }
  }
}

/** The version of vidtk that installed the bundle at `dir`; null if it is the user's; undefined if absent. */
function installedVersion(dir: string): string | null | undefined {
  const skill = join(dir, 'SKILL.md');
  if (!existsSync(dir)) {
    return undefined;
  }
  if (!existsSync(skill)) {
    return null;
  }
  return OWNER_LINE.exec(readFileSync(skill, 'utf8'))?.[1] ?? null;
}

function sameBundle(dir: string, files: Map<string, string>): boolean {
  let present: Map<string, string>;
  try {
    present = bundleFiles(dir);
  } catch {
    return false;
  }
  return (
    present.size === files.size && [...files].every(([path, text]) => present.get(path) === text)
  );
}

/** Write `files` as the directory `dir`, replacing a previous bundle by rename. */
function publishBundle(dir: string, files: Map<string, string>): void {
  mkdirSync(dirname(dir), { recursive: true });
  const suffix = randomBytes(6).toString('hex');
  const staged = `${dir}.vidtk-new-${suffix}`;
  const previous = `${dir}.vidtk-old-${suffix}`;
  try {
    for (const [path, text] of files) {
      mkdirSync(dirname(join(staged, path)), { recursive: true });
      writeFileSync(join(staged, path), text);
    }
    const had = existsSync(dir);
    if (had) {
      renameSync(dir, previous);
    }
    try {
      renameSync(staged, dir);
    } catch (error) {
      if (had) {
        renameSync(previous, dir);
      }
      throw error;
    }
    rmSync(previous, { recursive: true, force: true });
  } finally {
    rmSync(staged, { recursive: true, force: true });
  }
}

/**
 * Install the packaged skill under `root` (the project directory, or the home directory
 * for user scope). With `dryRun`, report what would change and write nothing.
 */
export function installSkill(options: {
  scope: 'project' | 'user';
  root?: string;
  dryRun?: boolean;
}): InstallResult {
  const root = options.root ?? (options.scope === 'user' ? homedir() : process.cwd());
  const packaged = bundleFiles();
  const files = new Map(packaged);
  files.set('SKILL.md', withOwnerLine(packaged.get('SKILL.md')!));

  // Check every target before writing any, so a refusal leaves nothing half-installed.
  const plans = SKILL_ROOTS.map((skillsRoot) => {
    const path = `${skillsRoot}/${SKILL_NAME}`;
    const dir = join(root, path);
    assertNoLinks(root, dir);
    const found = installedVersion(dir);
    if (found === null) {
      throw new CliError(
        `${dir} exists and was not installed by vidtk; move it aside to install the vidtk skill there`,
      );
    }
    if (found !== undefined && compareVersions(found, VERSION) > 0) {
      throw new CliError(
        `${dir} was installed by vidtk ${found}, newer than this vidtk ${VERSION}; run the newer vidtk`,
      );
    }
    const unchanged = found !== undefined && sameBundle(dir, files);
    return { path, dir, exists: found !== undefined, unchanged };
  });

  const targets = plans.map(({ path, dir, exists, unchanged }): InstallTarget => {
    if (unchanged) {
      return { path, action: 'unchanged' };
    }
    if (options.dryRun) {
      return { path, action: exists ? 'would update' : 'would create' };
    }
    publishBundle(dir, files);
    return { path, action: exists ? 'updated' : 'created' };
  });
  return { scope: options.scope, root, version: VERSION, targets };
}
