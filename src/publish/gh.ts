/**
 * What publishing asks of GitHub, all through the GitHub CLI the user has signed in to:
 * read a release and its assets, upload to it, comment on an issue with attachments,
 * and read the comment back. Every answer is parsed with a schema before it is used.
 *
 * `Gh` is the seam: the tests put a fake `gh` on `PATH` and call the same runner.
 */

import { spawnSync } from 'node:child_process';
import { z } from 'zod';
import { CliError } from '../core/errors.js';

export interface GhOptions {
  /** Milliseconds before the command is stopped. */
  timeoutMs: number;
  /** The directory it runs in; `--attach` resolves a Markdown link's path against it. */
  cwd?: string;
}

/** Run `gh` with these arguments and return its standard output, or throw naming it. */
export type Gh = (args: readonly string[], options: GhOptions) => string;

const GH_INSTALL = 'install the GitHub CLI (https://cli.github.com) and run `gh auth login`';

/**
 * A `gh` command that ran and failed, such as a release that does not exist. A missing
 * `gh` or a timeout is a plain `CliError`: the environment, not the thing checked.
 */
export class GhCommandError extends CliError {
  constructor(message: string) {
    super(message);
    this.name = 'GhCommandError';
  }
}

/** The real runner: `gh` from `PATH` (or from `env.PATH`), with vidtk's environment. */
export function ghRunner(env: NodeJS.ProcessEnv = process.env): Gh {
  return (args, options) => {
    const shown = `gh ${args.join(' ')}`;
    const result = spawnSync('gh', args, {
      encoding: 'utf8',
      env,
      timeout: options.timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
      ...(options.cwd === undefined ? {} : { cwd: options.cwd }),
    });
    const error = result.error as NodeJS.ErrnoException | undefined;
    if (error?.code === 'ENOENT') {
      throw new CliError(`gh not found on PATH: ${GH_INSTALL}`);
    }
    if (error?.code === 'ETIMEDOUT') {
      throw new CliError(
        `\`${shown}\` took longer than ${options.timeoutMs / 1000} s; raise publish.timeout ` +
          'for a slow connection',
      );
    }
    if (error !== undefined) {
      throw new CliError(`\`${shown}\` did not run: ${error.message}`);
    }
    if (result.status !== 0) {
      const stderr = (result.stderr as string | null)?.trim() ?? '';
      throw new GhCommandError(`\`${shown}\` failed: ${stderr || 'no message'}`);
    }
    return result.stdout;
  };
}

/** The first `gh` that can attach files to a comment (`gh issue comment --attach`). */
export const ATTACH_VERSION = [2, 99, 0] as const;

/** The version `gh --version` reports, as numbers, or null when it reports none. */
export function parseGhVersion(text: string): number[] | null {
  const match = /gh version (\d+)\.(\d+)\.(\d+)/.exec(text);
  return match ? match.slice(1, 4).map(Number) : null;
}

const atLeast = (version: readonly number[], floor: readonly number[]): boolean => {
  for (let i = 0; i < floor.length; i++) {
    if ((version[i] ?? 0) !== floor[i]) {
      return (version[i] ?? 0) > floor[i]!;
    }
  }
  return true;
};

/** Refuse a `gh` too old to attach files, naming the remedy. */
export function requireAttachSupport(gh: Gh, timeoutMs: number): void {
  const text = gh(['--version'], { timeoutMs });
  const version = parseGhVersion(text);
  if (version === null || !atLeast(version, ATTACH_VERSION)) {
    const found = version === null ? 'a gh that reports no version' : `gh ${version.join('.')}`;
    throw new CliError(
      `--host attachments needs gh ${ATTACH_VERSION.join('.')} or later, for ` +
        `\`gh issue comment --attach\`; found ${found}. Upgrade gh (\`brew upgrade gh\`, or ` +
        'https://cli.github.com), or publish to a release with --host release',
    );
  }
}

/** OWNER/REPO of the repository `gh` resolves for the current directory. */
export function currentRepo(gh: Gh, timeoutMs: number): string {
  const answer = parseAnswer(
    z.strictObject({ nameWithOwner: z.string().regex(/^[\w.-]+\/[\w.-]+$/) }),
    gh(['repo', 'view', '--json', 'nameWithOwner'], { timeoutMs }),
    'gh repo view',
  );
  return answer.nameWithOwner;
}

/** An asset as `gh release view --json assets` reports it; GitHub adds fields over time. */
const ReleaseAsset = z.looseObject({
  name: z.string(),
  size: z.number().int().nonnegative(),
  /** `sha256:<hex>`, reported for assets uploaded since mid-2025. */
  digest: z.string().nullable().optional(),
  /** `uploaded` once GitHub has every byte; an interrupted upload stays `starter`. */
  state: z.string(),
});
export type ReleaseAsset = z.infer<typeof ReleaseAsset>;

const Release = z.looseObject({
  tagName: z.string(),
  isDraft: z.boolean(),
  isImmutable: z.boolean(),
  assets: z.array(ReleaseAsset),
});
export type Release = z.infer<typeof Release>;

function parseAnswer<T>(schema: z.ZodType<T>, text: string, what: string): T {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new CliError(`${what} answered with no JSON: ${text.slice(0, 200)}`);
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new CliError(`${what} answered in an unexpected shape: ${result.error.message}`);
  }
  return result.data;
}

/** The release `tag` of `repo`, draft or published, with its assets. */
export function readRelease(gh: Gh, repo: string, tag: string, timeoutMs: number): Release {
  const release = parseAnswer(
    Release,
    gh(['release', 'view', tag, '--repo', repo, '--json', 'tagName,isDraft,isImmutable,assets'], {
      timeoutMs,
    }),
    `gh release view ${tag}`,
  );
  if (release.tagName !== tag) {
    throw new CliError(`gh release view ${tag} answered for ${release.tagName}`);
  }
  return release;
}

/** Upload files to a release under their file names; never with `--clobber`. */
export function uploadToRelease(
  gh: Gh,
  repo: string,
  tag: string,
  files: readonly string[],
  timeoutMs: number,
): void {
  gh(['release', 'upload', tag, ...files, '--repo', repo], { timeoutMs });
}

/**
 * Comment on an issue with files attached, and return the comment's id. `gh` uploads each
 * `--attach` file and rewrites the body's link to its local path to the uploaded URL.
 */
export function commentWithAttachments(
  gh: Gh,
  options: {
    repo: string;
    issue: number;
    bodyFile: string;
    /** Paths relative to `cwd`, as the body's links spell them. */
    files: readonly string[];
    cwd: string;
    timeoutMs: number;
  },
): number {
  const out = gh(
    [
      'issue',
      'comment',
      String(options.issue),
      '--repo',
      options.repo,
      '--body-file',
      options.bodyFile,
      ...options.files.flatMap((file) => ['--attach', file]),
    ],
    { timeoutMs: options.timeoutMs, cwd: options.cwd },
  );
  const id = /#issuecomment-(\d+)\s*$/.exec(out.trim());
  if (!id) {
    throw new CliError(`gh issue comment answered with no comment URL: ${out.slice(0, 200)}`);
  }
  return Number(id[1]);
}

/** The body of an issue comment. */
export function readComment(gh: Gh, repo: string, id: number, timeoutMs: number): string {
  return parseAnswer(
    z.looseObject({ body: z.string() }),
    gh(['api', `repos/${repo}/issues/comments/${id}`], { timeoutMs }),
    `gh api repos/${repo}/issues/comments/${id}`,
  ).body;
}

/** The command that removes one asset from a release, for the user to run. */
export function deleteAssetCommand(repo: string, tag: string, name: string): string {
  return `gh release delete-asset ${tag} ${name} --repo ${repo}`;
}
