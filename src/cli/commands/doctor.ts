/** `vidtk doctor`: report the external programs and assets the pipeline needs. */

import type { Command } from 'commander';
import { swiftToolchain } from '../../backends/macos/build.js';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { ASCIINEMA_3 } from '../../backends/terminal/take.js';
import { meetsFloor, NODE_FLOOR } from '../../core/package.js';
import { findChrome } from '../../render/chrome.js';
import { fontsDir, missingFaces } from '../../render/fonts.js';
import {
  hasEncoder,
  OPTIONAL_ENCODERS,
  probeProgram,
  programOutput,
  programVersion,
  whichProgram,
} from '../../core/tools.js';
import { context } from '../lib/context.js';
import { ICONS } from '../lib/output.js';

interface Check {
  ok: boolean;
  detail: string;
}

/** How long each read-only `gh` probe may take: `gh auth status` asks the network. */
const GH_PROBE_MS = 10_000;
/** The first gh with `--attach` on `gh issue comment` (cli/cli v2.99.0, 2026-09-01). */
const GH_ATTACH_VERSION = [2, 99] as const;

/**
 * gh is optional: no publishing command runs it, but `vidtk guide github` and
 * `prepare`'s next steps name it. This row runs only `gh --version` and `gh auth status`,
 * read-only and time-bounded (tests/no-host-cli.test.ts holds it to those); a missing or
 * signed-out gh is reported, never a failure.
 */
function ghCheck(): Check {
  const gh = whichProgram('gh');
  if (gh === undefined) {
    return {
      ok: true,
      detail:
        'optional, not on PATH: the GitHub guide’s commands use it; install it from https://cli.github.com',
    };
  }
  const version = probeProgram(gh, ['--version'], GH_PROBE_MS).output.split('\n')[0]!.trim();
  const [major = 0, minor = 0] = (/(\d+)\.(\d+)/.exec(version) ?? []).slice(1).map(Number);
  const attach =
    major > GH_ATTACH_VERSION[0] ||
    (major === GH_ATTACH_VERSION[0] && minor >= GH_ATTACH_VERSION[1])
      ? ''
      : `; issue attachments (--attach) need ${GH_ATTACH_VERSION.join('.')} or later`;
  const auth = probeProgram(gh, ['auth', 'status'], GH_PROBE_MS);
  const signedIn =
    auth.status === 0
      ? 'signed in'
      : auth.status === null
        ? 'auth status timed out'
        : 'not signed in: run gh auth login';
  return { ok: true, detail: `${version || 'gh'}; ${signedIn}${attach}` };
}

/** An optional encoder: present, or what to install for it. */
function optionalEncoder(ffmpeg: string | undefined, encoder: string): Check {
  return {
    ok: true,
    detail:
      ffmpeg === undefined
        ? 'needs ffmpeg'
        : hasEncoder(ffmpeg, encoder)
          ? `ffmpeg has ${encoder}`
          : `unavailable: ${OPTIONAL_ENCODERS[encoder]!.remedy}`,
  };
}

function checks(): Record<string, Check> {
  const asciinema = whichProgram('asciinema');
  const asciinemaVersion = asciinema ? programVersion(asciinema, ['--version']) : '';
  const ffmpeg = whichProgram('ffmpeg');
  const chrome = findChrome();
  const fontsMissing = missingFaces().length > 0;
  return {
    node: meetsFloor(process.versions.node)
      ? { ok: true, detail: process.version }
      : { ok: false, detail: `${process.version}; needs Node ${NODE_FLOOR.join('.')} or newer` },
    asciinema: {
      ok: ASCIINEMA_3.test(asciinemaVersion),
      detail: asciinema ? asciinemaVersion : 'not on PATH (needs 3.x)',
    },
    ffmpeg: {
      ok:
        ffmpeg !== undefined &&
        programOutput(ffmpeg, ['-hide_banner', '-encoders']).includes('libx264'),
      detail: ffmpeg ? programVersion(ffmpeg, ['-version']) : 'not on PATH (needs libx264)',
    },
    // WebP and AV1 are optional deliveries, so an ffmpeg without one is reported, not a failure.
    webp: optionalEncoder(ffmpeg, 'libwebp_anim'),
    webm: optionalEncoder(ffmpeg, 'libsvtav1'),
    chrome:
      chrome === undefined
        ? { ok: false, detail: 'not found: install Google Chrome or Chromium, or set CHROME_PATH' }
        : { ok: true, detail: chrome },
    gh: ghCheck(),
    // The macos backend builds its host with Swift on first use, and runs only on macOS.
    swift: {
      ok: true,
      detail:
        process.platform === 'darwin'
          ? `optional, for the native macOS host: ${swiftToolchain().detail}`
          : 'not needed: the macos backend runs only on macOS',
    },
    // Missing fonts are not a fault: the first render fetches them into the cache.
    fonts: {
      ok: true,
      detail: fontsMissing
        ? `not fetched yet; the first render, or \`vidtk fonts\`, puts them in ${fontsDir()}`
        : `Planetaire Mono Text in ${fontsDir()}`,
    },
  };
}

export function registerDoctor(program: Command): void {
  program
    .command('doctor')
    .description('report the external programs and assets the pipeline needs')
    .action((_opts: object, command: Command) => {
      const { out } = context(command);
      const found = checks();
      const ok = Object.values(found).every((c) => c.ok);
      const lines = Object.entries(found).map(
        ([name, c]) =>
          `  ${c.ok ? out.colors.success(ICONS.SUCCESS) : out.colors.error(ICONS.ERROR)} ${name.padEnd(10)} ${c.detail}`,
      );
      out.result({ ok, checks: found }, lines.join('\n'));
      if (!ok) {
        process.exitCode = EXIT_CHECK_FAILED;
      }
    });
}
