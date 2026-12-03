/**
 * The macOS host, built on first use.
 *
 * The host's Swift sources ship in the package (`macos-host/`), and a host is built from
 * them with `swift build` the first time a take needs one, into the user cache
 * (`src/core/cache.ts`), never into the package. A build is keyed by vidtk's version and
 * the SHA-256 of the host's sources, so a new release or an edited source builds again
 * and every other run reuses the binary. The sources are copied into a staging directory
 * in the cache and built there, so SwiftPM's own files (`.build`, `.swiftpm`) never land
 * in the package, and the finished binary is published into its keyed directory by
 * rename, so a reader never sees a half-written one.
 */

import { createHash } from 'node:crypto';
import {
  accessSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
} from 'node:fs';
import { rm } from 'node:fs/promises';
import { dirname, join, relative } from 'node:path';
import { cacheDir } from '../../core/cache.js';
import { spawn, spawnSync } from '../../core/commands.js';
import { CliError, EXIT_INTERRUPTED } from '../../core/errors.js';
import { onStop } from '../../gui/lifecycle.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import { VERSION } from '../../core/package.js';
import { PACKAGE_ROOT } from '../../core/paths.js';
import { whichProgram } from '../../core/tools.js';

/** The host's sources inside the package, which vidtk only reads. */
export const HOST_SOURCES: string = join(PACKAGE_ROOT, 'macos-host');
/** The executable product `macos-host/Package.swift` declares. */
export const HOST_PRODUCT = 'vidtk-macos-host';

/**
 * The bound on one `swift build` of the host. A release build of the host took 11 to 12 s
 * from clean on a 10-core M1 Pro at a load average of 10 (Swift 6.3.3, 2026-12-02); the
 * bound leaves room for a cold module cache and a loaded or slower machine, such as a CI
 * runner, and stops a build that waits without end on a SwiftPM lock.
 */
export const BUILD_BOUND_MS = 300_000;
/** The bound on asking the toolchain its version. */
const PROBE_BOUND_MS = 30_000;
/** The end of a failed build's output kept to explain it. */
const OUTPUT_TAIL_CHARS = 4_000;

const INSTALL_SWIFT =
  'install the Xcode Command Line Tools with `xcode-select --install` (or install Xcode), then try again';

/**
 * Every file of the host's sources, relative to `dir`, in a fixed order. Dot entries are
 * left out: a developer's own `swift build` in a checkout leaves `.build` and `.swiftpm`
 * there, and neither is a source.
 */
export function hostSourceFiles(dir: string = HOST_SOURCES): string[] {
  const files: string[] = [];
  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) {
        continue;
      }
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else if (entry.isFile()) {
        files.push(relative(dir, path));
      }
    }
  };
  walk(dir);
  return files.sort();
}

/** The SHA-256 of the host's sources: each file's path and the digest of its bytes. */
export function hostSourceDigest(dir: string = HOST_SOURCES): string {
  const hash = createHash('sha256');
  for (const file of hostSourceFiles(dir)) {
    const content = createHash('sha256')
      .update(readFileSync(join(dir, file)))
      .digest('hex');
    hash.update(`${file}\0${content}\n`);
  }
  return hash.digest('hex');
}

/** Where the host built from sources with `digest` lives in the cache. */
export function hostBuildDir(digest: string, env: NodeJS.ProcessEnv = process.env): string {
  return join(cacheDir(env), 'macos-host', `${VERSION}-${digest.slice(0, 16)}`);
}

/** The Swift toolchain the build would use: whether it is usable, and its version or why not. */
export function swiftToolchain(): { ok: boolean; detail: string } {
  // Without the Command Line Tools, /usr/bin/swift is a stub that opens an installer
  // dialog, so the developer directory is checked before swift is ever run.
  const selected = spawnSync('xcode-select', ['-p'], {
    encoding: 'utf8',
    timeout: PROBE_BOUND_MS,
  });
  const developer = typeof selected.stdout === 'string' ? selected.stdout.trim() : '';
  if (selected.status !== 0 || developer === '' || !existsSync(developer)) {
    return { ok: false, detail: `no Xcode Command Line Tools: ${INSTALL_SWIFT}` };
  }
  const swift = whichProgram('swift');
  if (swift === undefined) {
    return { ok: false, detail: `swift is not on PATH: ${INSTALL_SWIFT}` };
  }
  const version = spawnSync(swift, ['--version'], { encoding: 'utf8', timeout: PROBE_BOUND_MS });
  const text = `${typeof version.stdout === 'string' ? version.stdout : ''}${
    typeof version.stderr === 'string' ? version.stderr : ''
  }`;
  const line = /Apple Swift version [^\n]*|Swift version [^\n]*/.exec(text)?.[0];
  if (version.status !== 0 || line === undefined) {
    return { ok: false, detail: `swift --version failed: ${text.trim() || 'no output'}` };
  }
  const major = /Swift version (\d+)\./.exec(line)?.[1];
  if (major === undefined || Number(major) < 6) {
    return { ok: false, detail: `the macOS host needs Swift 6 or later; found ${line.trim()}` };
  }
  return { ok: true, detail: line.trim() };
}

/** Run `swift` with `args`, under BUILD_BOUND_MS; reject with the end of its output. */
function runSwift(args: string[], signal: AbortSignal): Promise<string> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    // Its own process group, so a build past its bound is stopped with every compiler
    // process it started, not only the driver.
    const child = spawn('swift', args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    let output = '';
    let stdout = '';
    const keep = (chunk: Buffer): void => {
      output = (output + chunk.toString('utf8')).slice(-OUTPUT_TAIL_CHARS);
    };
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
      keep(chunk);
    });
    child.stderr.on('data', keep);
    let late = false;
    const killGroup = (): void => {
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, 'SIGKILL');
        } catch {
          // The driver and its compilers have already exited.
        }
      }
    };
    signal.addEventListener('abort', killGroup, { once: true });
    const bound = setTimeout(() => {
      late = true;
      killGroup();
    }, BUILD_BOUND_MS);
    child.on('error', (error) => {
      clearTimeout(bound);
      reject(new CliError(`could not run swift: ${error.message}: ${INSTALL_SWIFT}`));
    });
    child.on('close', (code, exitSignal) => {
      clearTimeout(bound);
      signal.removeEventListener('abort', killGroup);
      if (signal.aborted) {
        reject(signal.reason as Error);
      } else if (late) {
        reject(
          new CliError(
            `swift ${args[0] ?? ''} did not finish in ${BUILD_BOUND_MS / 1000} s:\n${output.trim()}`,
          ),
        );
      } else if (code === 0) {
        resolve(stdout);
      } else {
        reject(
          new CliError(`swift ${args.join(' ')} failed (${code ?? exitSignal}):\n${output.trim()}`),
        );
      }
    });
  });
}

function isExecutable(path: string): boolean {
  try {
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export interface BuildOptions {
  /** The sources to build; the package's own by default. */
  sources?: string;
  env?: NodeJS.ProcessEnv;
  /** Told once when a build starts, since a first build takes a while. */
  onProgress?: (message: string) => void;
}

/**
 * The path of a host built from `sources`, building it into the cache first when no build
 * of these sources and this version is there.
 */
export async function buildHost(options: BuildOptions = {}): Promise<string> {
  const controller = new AbortController();
  const build = buildHostInCache(options, controller.signal);
  const stop = onStop(async () => {
    controller.abort(new CliError('the Swift host build was interrupted', EXIT_INTERRUPTED));
    // The build owns its private staging directory until its compiler closes and cleanup finishes.
    await build.catch(() => undefined);
  });
  try {
    const binary = await build;
    controller.signal.throwIfAborted();
    return binary;
  } finally {
    await stop();
  }
}

async function buildHostInCache(options: BuildOptions, signal: AbortSignal): Promise<string> {
  if (process.platform !== 'darwin') {
    throw new CliError(`the macos backend runs only on macOS, not ${process.platform}`);
  }
  const sources = options.sources ?? HOST_SOURCES;
  const digest = hostSourceDigest(sources);
  const dir = hostBuildDir(digest, options.env);
  const binary = join(dir, HOST_PRODUCT);
  if (isExecutable(binary)) {
    return binary;
  }
  const toolchain = swiftToolchain();
  if (!toolchain.ok) {
    throw new CliError(`the macos backend builds its host with Swift: ${toolchain.detail}`);
  }
  options.onProgress?.(`building the macOS host with ${toolchain.detail} (first use)`);
  const parent = join(cacheDir(options.env), 'macos-host');
  mkdirSync(parent, { recursive: true });
  const staging = mkdtempSync(join(parent, '.build-'));
  try {
    // Exactly the files the digest covers, as plain writable files whatever the package's
    // own permissions are, so the build is of what its key names.
    const copy = join(staging, 'src');
    for (const file of hostSourceFiles(sources)) {
      mkdirSync(dirname(join(copy, file)), { recursive: true });
      copyFileSync(join(sources, file), join(copy, file));
      chmodSync(join(copy, file), 0o644);
    }
    const scratch = join(staging, 'scratch');
    const common = ['-c', 'release', '--package-path', copy, '--scratch-path', scratch];
    await runSwift(['build', ...common, '--product', HOST_PRODUCT], signal);
    const bin = (await runSwift(['build', ...common, '--show-bin-path'], signal))
      .trim()
      .split('\n')
      .pop();
    const built = join(bin ?? '', HOST_PRODUCT);
    if (!bin || !isExecutable(built)) {
      throw new CliError(`swift build reported success but left no ${HOST_PRODUCT} in ${bin}`);
    }
    const out = join(staging, 'out');
    mkdirSync(out);
    copyFileSync(built, join(out, HOST_PRODUCT));
    writeJsonAtomic(join(out, 'build.json'), {
      vidtk: VERSION,
      sources_sha256: digest,
      swift: toolchain.detail,
    });
    try {
      renameSync(out, dir);
    } catch (error) {
      // Another vidtk finished the same build first; its binary is the same.
      if (!isExecutable(binary)) {
        throw error;
      }
    }
    return binary;
  } finally {
    // A compiler finishing after cancellation can race cleanup. Keep the build result
    // and tell the caller where any files that could not be removed remain.
    try {
      await rm(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      options.onProgress?.(`could not remove the Swift build directory ${staging}: ${detail}`);
    }
  }
}
