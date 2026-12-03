/**
 * Install the programs the e2e and same-frames jobs need:
 * `node dist/scripts/install-tools.js <bin-dir> [--ffmpeg-only]`.
 *
 * asciinema 3.x comes from its release binary, verified by SHA-256 before it is made
 * executable in <bin-dir> (which the caller puts on PATH): the terminal backend needs 3.x,
 * which no runner image or apt archive ships. v3.2.1 was published 2026-06-16, past the
 * 14-day cool-off. ffmpeg comes from the platform's package manager. Each program then
 * prints its version, so a job log names what it ran.
 */

import { createHash } from 'node:crypto';
import { chmodSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeFileAtomic } from '../src/core/fsutil.js';
import { requireEncoderFor } from '../src/core/tools.js';
import { fail, output, run } from './lib/process.js';

const ASCIINEMA_VERSION = 'v3.2.1';

/** The pinned asciinema release binary for each runner platform. */
export const ASCIINEMA: Record<string, { target: string; sha256: string }> = {
  'linux-x64': {
    target: 'x86_64-unknown-linux-gnu',
    sha256: '1b405bbda565b33c3c4718de67fedc3535580603c0694b1ff3fb04f363430a20',
  },
  'darwin-arm64': {
    target: 'aarch64-apple-darwin',
    sha256: '1f0c76da7855601df93e5dccdf69b7c683b81beff1411e38b3802de1f5fc7a1c',
  },
};

/** Whether `bytes` are the pinned binary; throws naming both digests when not. */
export function verifyDigest(bytes: Uint8Array, expected: string, what: string): void {
  const actual = createHash('sha256').update(bytes).digest('hex');
  if (actual !== expected) {
    throw new Error(`${what} has SHA-256 ${actual}, not the pinned ${expected}`);
  }
}

async function installAsciinema(bin: string): Promise<void> {
  const platform = `${process.platform}-${process.arch}`;
  const pinned = ASCIINEMA[platform];
  if (pinned === undefined) {
    throw new Error(`no pinned asciinema binary for ${platform}`);
  }
  const url = `https://github.com/asciinema/asciinema/releases/download/${ASCIINEMA_VERSION}/asciinema-${pinned.target}`;
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) {
    throw new Error(`${url}: HTTP ${response.status}`);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  verifyDigest(bytes, pinned.sha256, url);
  const path = join(bin, 'asciinema');
  writeFileAtomic(path, bytes);
  chmodSync(path, 0o755);
  run(path, ['--version']);
}

function installFfmpeg(): void {
  let ffmpeg = 'ffmpeg';
  if (process.platform === 'linux') {
    run('sudo', ['apt-get', 'update', '-q']);
    run('sudo', ['apt-get', 'install', '-y', '-q', 'ffmpeg']);
  } else if (process.platform === 'darwin') {
    run('brew', ['install', 'ffmpeg-full']);
    // Homebrew leaves the full formula outside its default PATH.
    const bin = join(output('brew', ['--prefix', 'ffmpeg-full']).trim(), 'bin');
    ffmpeg = join(bin, 'ffmpeg');
    const actionsPath = process.env.GITHUB_PATH;
    if (actionsPath !== undefined) {
      writeFileAtomic(actionsPath, `${readFileSync(actionsPath, 'utf8')}${bin}\n`);
    }
  } else {
    throw new Error(`no ffmpeg install for ${process.platform}`);
  }
  run(ffmpeg, ['-hide_banner', '-version']);
  requireEncoderFor(ffmpeg, 'webp');
}

async function main(args: string[]): Promise<void> {
  const bin = args.find((arg) => !arg.startsWith('--'));
  if (bin === undefined) {
    throw new Error('usage: install-tools <bin-dir> [--ffmpeg-only]');
  }
  if (!args.includes('--ffmpeg-only')) {
    await installAsciinema(bin);
  }
  installFfmpeg();
}

if (process.argv[1]?.endsWith('install-tools.js')) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    fail('install-tools', error);
  });
}
