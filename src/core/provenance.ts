/**
 * What a receipt records about where a take or a video came from, so that a reader can
 * tell later whether it still matches its sources: vidtk's own version, the Git commit of
 * the scenario's repository and whether its tree had uncommitted changes, and the SHA-256
 * of each input and output file.
 *
 * A receipt never holds an absolute path, so it names no machine and stays true when its
 * directory is moved or published. Files a take or a render wrote (casts, masters, videos)
 * are named relative to the receipt's own directory, where they normally sit. A source,
 * the scenario, is named relative to the root of its Git repository, which is what its
 * commit refers to, or by its file name alone outside a repository. Paths use `/`.
 */

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path';
import { VERSION } from './package.js';

/** The Git state of the repository holding a source, or null outside one. */
export interface SourceState {
  commit: string;
  /** The repository's root, for naming sources; never written to a receipt. */
  root: string;
  /** True when tracked files differ from the commit or untracked files are present. */
  dirty: boolean;
}

export interface Provenance {
  vidtk: string;
  /** The commit of the repository holding the scenario (or cast), and whether its tree was dirty. */
  source: Omit<SourceState, 'root'> | null;
  /** SHA-256 of each file read or written, by its receipt-relative path. */
  sha256: Record<string, string>;
}

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/**
 * The Git state of the repository containing `dir`. Git variables a hook or a parent
 * repository exported (GIT_DIR and its kin) are dropped, so the answer is about `dir`.
 */
export function sourceState(dir: string): SourceState | null {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')),
  );
  const git = (...args: string[]) =>
    spawnSync('git', ['-C', dir, ...args], { encoding: 'utf8', env });
  const head = git('rev-parse', '--verify', '--quiet', 'HEAD');
  const root = git('rev-parse', '--show-toplevel');
  const status = git('status', '--porcelain', '--untracked-files=normal');
  if (head.status !== 0 || root.status !== 0 || status.status !== 0) {
    return null;
  }
  return {
    commit: head.stdout.trim(),
    root: root.stdout.trim(),
    dirty: status.stdout.trim() !== '',
  };
}

/** How a receipt names a source file: relative to its repository's root, else by file name. */
export function sourceName(file: string, state: SourceState | null): string {
  const inside =
    state === null ? undefined : relative(realpathSync(state.root), realpathSync(file));
  return inside === undefined || inside.startsWith('..') || isAbsolute(inside)
    ? basename(file)
    : inside.split(sep).join('/');
}

/**
 * `target` relative to the directory of `receipt`, with `/` separators. A target that
 * shares no directory with the receipt but the filesystem root is named by its file name
 * alone: the path between them would climb to the root and name the machine, as
 * `../../home/alice/casts/demo.cast` does.
 */
export function receiptRelative(receipt: string, target: string): string {
  const from = resolve(dirname(receipt));
  const path = relative(from, resolve(target));
  const climbs = path.split(sep).filter((part) => part === '..').length;
  const depth = from.split(sep).filter((part) => part !== '').length;
  if (isAbsolute(path) || (climbs > 0 && climbs >= depth)) {
    return basename(target);
  }
  return path.split(sep).join('/');
}

/**
 * Provenance for a receipt at `receipt`: the repository state `source` holds, and the
 * digest of each source (named by `sourceName`) and each output (named receipt-relative).
 * The caller samples `source` with `sourceState` before its command writes anything, so a
 * receipt says whether the tree was dirty before the take, not that the take dirtied it.
 */
export function provenance(
  receipt: string,
  source: SourceState | null,
  files: { sources: string[]; outputs: string[] },
): Provenance {
  const digests: [string, string][] = [
    ...files.sources.map((file): [string, string] => [sourceName(file, source), sha256File(file)]),
    ...files.outputs.map((file): [string, string] => [
      receiptRelative(receipt, file),
      sha256File(file),
    ]),
  ];
  return {
    vidtk: VERSION,
    source: source === null ? null : { commit: source.commit, dirty: source.dirty },
    sha256: Object.fromEntries(digests),
  };
}
