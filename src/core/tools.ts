/** Locating the external programs this tool drives, and asking them their versions. */

import { spawnSync } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { delimiter, join } from 'node:path';
import { CliError } from './errors.js';
import { NODE_FLOOR } from './package.js';

/** The absolute path of `name` on PATH, or undefined. */
export function whichProgram(
  name: string,
  path: string = process.env.PATH ?? '',
): string | undefined {
  for (const dir of path.split(delimiter)) {
    if (!dir) {
      continue;
    }
    const candidate = join(dir, name);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return undefined;
}

const INSTALL_HINTS: Record<string, string> = {
  asciinema: 'install asciinema 3.x (cargo install asciinema, or your package manager)',
  ffmpeg: 'install ffmpeg built with libx264',
  node: `install Node.js ${NODE_FLOOR.join('.')} or newer`,
};

export function findProgram(name: string): string {
  const found = whichProgram(name);
  if (!found) {
    throw new CliError(`${name} not found on PATH: ${INSTALL_HINTS[name] ?? `install ${name}`}`);
  }
  return found;
}

/** Everything a program prints (stdout then stderr) for `args`. */
export function programOutput(program: string, args: string[]): string {
  const result = spawnSync(program, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  // A program that cannot be spawned leaves both streams null despite the declared type.
  const stdout = result.stdout as string | null;
  const stderr = result.stderr as string | null;
  return `${stdout ?? ''}${stderr ?? ''}`;
}

/**
 * Run a program for at most `timeoutMs`, for a read-only probe that must not hang: its
 * exit status (null when it timed out or could not start) and everything it printed.
 */
export function probeProgram(
  program: string,
  args: string[],
  timeoutMs: number,
): { status: number | null; output: string } {
  const result = spawnSync(program, args, {
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const stdout = result.stdout as string | null;
  const stderr = result.stderr as string | null;
  return { status: result.status, output: `${stdout ?? ''}${stderr ?? ''}` };
}

/**
 * `env` without the variables a hook or a parent repository exports (GIT_DIR,
 * GIT_INDEX_FILE, and their kin), which would point Git at another repository than the
 * one it runs in. Every Git vidtk and its tests run gets it.
 */
export function gitEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith('GIT_')));
}

/** The first line a program prints for its version flag. */
export function programVersion(program: string, args: string[]): string {
  return programOutput(program, args).split('\n')[0]!.trim();
}

/** Encoders a delivery needs beyond libx264, with how to get one that has it. */
export const OPTIONAL_ENCODERS: Record<string, { profile: string; remedy: string }> = {
  libwebp_anim: {
    profile: 'webp',
    remedy:
      'on macOS, `brew install ffmpeg-full` and put "$(brew --prefix ffmpeg-full)/bin" ' +
      "first on PATH (Homebrew's ffmpeg has no libwebp); Debian and Ubuntu's ffmpeg has it",
  },
  libsvtav1: {
    profile: 'webm',
    remedy:
      "install an ffmpeg built with SVT-AV1 (`ffmpeg -encoders` lists libsvtav1): Homebrew's " +
      'ffmpeg and ffmpeg-full have it',
  },
};

/** Whether this ffmpeg has `encoder`. */
export function hasEncoder(ffmpeg: string, encoder: string): boolean {
  return new RegExp(`^\\s*\\S+\\s+${encoder}\\s`, 'm').test(
    programOutput(ffmpeg, ['-hide_banner', '-encoders']),
  );
}

/** Refuse, naming the remedy, when this ffmpeg cannot make `profile`. */
export function requireEncoderFor(ffmpeg: string, profile: string): void {
  for (const [encoder, { profile: needs, remedy }] of Object.entries(OPTIONAL_ENCODERS)) {
    if (needs === profile && !hasEncoder(ffmpeg, encoder)) {
      throw new CliError(
        `${ffmpeg} has no ${encoder} encoder, so it cannot make ${profile}: ${remedy}`,
      );
    }
  }
}
