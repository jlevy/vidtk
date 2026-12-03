/**
 * `vidtk verify`: check a lossless master frame-exactly against its cast, or a GUI take
 * and the videos rendered from it with every check (src/verify/gui.ts).
 */

import { type Command, Option } from 'commander';
import { EXIT_CHECK_FAILED } from '../../core/errors.js';
import { parseOverride } from '../../core/settings.js';
import { isTakeDir, takeSettings } from '../../gui/receipt.js';
import { verifyGuiTake } from '../../verify/gui.js';
import { verify } from '../../verify/verify.js';
import { context, integer } from '../lib/context.js';
import { checkLines } from '../lib/gui.js';

interface VerifyOptions {
  fps?: number;
  web?: string;
  still?: string;
  set: string[];
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

export function registerVerify(program: Command): void {
  program
    .command('verify')
    .description('check a master frame-exactly against its cast, or a GUI take with every check')
    .argument('<input>', 'the cast the video was rendered from, or the GUI take directory')
    .argument(
      '<master>',
      'the lossless master (`render --profile master`, or `make`’s *.master.mp4)',
    )
    .addOption(
      new Option(
        '--fps <n>',
        'terminal frames per second (default: the master’s own rate)',
      ).argParser(integer),
    )
    .option('--web <video>', 'GUI: the web MP4 to check (default: beside the master)')
    .option('--still <png>', 'GUI: also check this still')
    .option(
      '--set <path=value>',
      'GUI: set a setting the checks read, such as verify.cursor_slack, repeatable',
      collect,
      [],
    )
    .action((input: string, master: string, opts: VerifyOptions, command: Command) => {
      const { out } = context(command);
      if (isTakeDir(input)) {
        const { settings } = takeSettings(input, opts.set.map(parseOverride));
        const result = verifyGuiTake(input, {
          master,
          settings,
          ...(opts.web === undefined ? {} : { web: opts.web }),
          ...(opts.still === undefined ? {} : { still: opts.still }),
        });
        const passed = result.checks.filter((check) => check.ok).length;
        out.result(
          result,
          [
            `${result.ok ? out.colors.success('verified') : out.colors.error('failed')} ` +
              `${passed} of ${result.checks.length} checks passed`,
            ...checkLines(out, result),
          ].join('\n'),
        );
        if (!result.ok) {
          process.exitCode = EXIT_CHECK_FAILED;
        }
        return;
      }
      const result = verify(input, master, opts.fps);
      out.result(
        result,
        result.ok
          ? `${out.colors.success('verified')} ${result.expected_change_frames} change frames, each on its event’s frame`
          : `${out.colors.error('mismatch')} missing ${JSON.stringify(result.missing)} unexpected ${JSON.stringify(result.unexpected)}`,
      );
      if (!result.ok) {
        process.exitCode = EXIT_CHECK_FAILED;
      }
    });
}
