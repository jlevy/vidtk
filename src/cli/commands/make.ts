/** `vidtk make`: fonts, record, capture, verify, and deliver in one step. */

import { dirname, join } from 'node:path';
import type { Command } from 'commander';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { PROFILES } from '../../core/profiles.js';
import { sourceState } from '../../core/provenance.js';
import { take } from '../../backends/terminal/take.js';
import { loadScenario } from '../../scenario/terminal.js';
import { capture, deliver, writeRenderReceipt } from '../../render/capture.js';
import { verify } from '../../verify/verify.js';
import {
  context,
  ensureFonts,
  integer,
  nonNegativeInteger,
  positive,
  stem,
} from '../lib/context.js';

interface MakeOptions {
  out: string;
  gif?: boolean;
  fps: number;
  scale: number;
  margin: number;
  chrome?: string;
}

export function registerMake(program: Command): void {
  program
    .command('make')
    .description('take, render, verify, and deliver in one step')
    .argument('<scenario>', 'scenario YAML file')
    .option('--out <dir>', 'output directory', 'out')
    .option('--gif', 'also deliver a README-sized GIF')
    .option('--fps <n>', 'frames per second', integer, 60)
    .option('--scale <n>', 'device pixels per CSS pixel', positive, 2)
    .option('--margin <px>', 'background margin around the window', nonNegativeInteger, 32)
    .option(
      '--chrome <path>',
      'Chrome executable (default: CHROME_PATH, then the usual install places)',
    )
    .action(async (scenario: string, opts: MakeOptions, command: Command) => {
      const { options, out } = context(command);
      const name = stem(scenario);
      const cast = join(opts.out, `${name}.cast`);
      const master = join(opts.out, `${name}.master.mp4`);
      const loaded = loadScenario(scenario); // Refuse a bad scenario before any work.
      // The tree as it was before anything ran: every receipt this make writes records it.
      const source = sourceState(dirname(loaded.file));
      await ensureFonts(out);
      out.note(`taking ${scenario} (commands run for real)`);
      const recorded = take(scenario, cast, { quiet: options.quiet || options.json, source });
      out.note(`capturing ${master}`);
      const captured = await capture(cast, master, {
        fps: opts.fps,
        fontSize: loaded.terminal.font_size,
        scale: opts.scale,
        margin: opts.margin,
        ...(opts.chrome === undefined ? {} : { chromePath: opts.chrome }),
        onProgress: (done, total) => {
          out.note(`  frame ${done} / ${total}`);
        },
      });
      const verified = verify(cast, master, opts.fps);
      if (!verified.ok) {
        out.result(
          { record: recorded, capture: captured, verify: verified, deliveries: [] },
          `${out.colors.error('timing mismatch')} in ${out.colors.path(master)}; nothing delivered\n` +
            `  missing ${JSON.stringify(verified.missing)} unexpected ${JSON.stringify(verified.unexpected)}`,
        );
        process.exitCode = EXIT_CHECK_FAILED;
        return;
      }
      const deliveries: string[] = [];
      for (const profileName of opts.gif ? (['web', 'gif'] as const) : (['web'] as const)) {
        const video = join(opts.out, `${name}${PROFILES[profileName].extension}`);
        out.note(`delivering ${video}`);
        writeRenderReceipt(
          cast,
          video,
          profileName,
          captured,
          await deliver(captured, video, profileName),
          true,
          source,
        );
        deliveries.push(video);
      }
      out.result(
        { record: recorded, capture: captured, verify: verified, deliveries },
        `${out.colors.success('made')} ${deliveries.map((d) => out.colors.path(d)).join(', ')}\n` +
          recorded.steps
            .map((s) => `  ${s.label.padEnd(24)} ${s.wall_seconds.toFixed(3)} s`)
            .join('\n'),
      );
    });
}
