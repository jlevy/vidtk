/** `vidtk doctor`: report the external programs and assets the pipeline needs. */

import type { Command } from 'commander';
import { swiftToolchain } from '../../backends/macos/build.js';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { findChrome } from '../../render/chrome.js';
import { fontsDir, missingFaces } from '../../render/fonts.js';
import {
  hasEncoder,
  OPTIONAL_ENCODERS,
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

function checks(): Record<string, Check> {
  const asciinema = whichProgram('asciinema');
  const asciinemaVersion = asciinema ? programVersion(asciinema, ['--version']) : '';
  const ffmpeg = whichProgram('ffmpeg');
  const chrome = findChrome();
  const fontsMissing = missingFaces().length > 0;
  return {
    node: { ok: Number(process.versions.node.split('.')[0]) >= 22, detail: process.version },
    asciinema: {
      ok: /\b3\.\d+/.test(asciinemaVersion),
      detail: asciinema ? asciinemaVersion : 'not on PATH (needs 3.x)',
    },
    ffmpeg: {
      ok:
        ffmpeg !== undefined &&
        programOutput(ffmpeg, ['-hide_banner', '-encoders']).includes('libx264'),
      detail: ffmpeg ? programVersion(ffmpeg, ['-version']) : 'not on PATH (needs libx264)',
    },
    // WebP is an optional delivery, so an ffmpeg without it is reported, not a failure.
    webp: {
      ok: true,
      detail:
        ffmpeg === undefined
          ? 'needs ffmpeg'
          : hasEncoder(ffmpeg, 'libwebp_anim')
            ? 'ffmpeg has libwebp_anim'
            : `unavailable: ${OPTIONAL_ENCODERS.libwebp_anim!.remedy}`,
    },
    chrome:
      chrome === undefined
        ? { ok: false, detail: 'not found: install Google Chrome or Chromium, or set CHROME_PATH' }
        : { ok: true, detail: chrome },
    // The macos backend builds its host with Swift on first use, and runs only on macOS.
    swift:
      process.platform === 'darwin'
        ? swiftToolchain()
        : { ok: true, detail: 'not needed: the macos backend runs only on macOS' },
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
