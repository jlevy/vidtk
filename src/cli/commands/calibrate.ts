/**
 * `vidtk calibrate`: film a page of known motion (`stage/calibrate.html`) through a
 * backend's real-time camera, read every frame it kept, compare what the frames show with
 * what the page says it drew, and write the camera's profile, `calibration.json`. The
 * profile says what the camera delivers and how well it times it, whether it catches
 * hitches, a layout shift and a flash the page makes on cue, and how small a metric it
 * can resolve; `vidtk audit --calibration` reads metrics against it. The terminal backend
 * has no camera: its profile times the cast against a script that writes on a schedule.
 *
 * A camera that misses a positive control, delivers fewer frames than its floor, or
 * cannot be read fails the command (exit 1) with the reasons.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Command, Option } from 'commander';
import { guiBackend } from '../../backends/registry.js';
import { filmCalibration } from '../../calibrate/film.js';
import { profileCalibration } from '../../calibrate/measure.js';
import { guiProfileLines } from '../../calibrate/report.js';
import { CALIBRATION_REPEATS, CALIBRATION_SCALE } from '../../calibrate/scenario.js';
import { calibrateTerminal, terminalProfileLines } from '../../calibrate/terminal.js';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import { CALIBRATION_FILE } from '../../measure/calibration.js';
import { context, integer } from '../lib/context.js';
import type { Output } from '../lib/output.js';

const BACKENDS = ['chrome', 'macos', 'terminal'] as const;
type Backend = (typeof BACKENDS)[number];

interface CalibrateOptions {
  backend: Backend;
  out?: string;
  repeats: number;
  from?: string;
  overhead: boolean;
  chrome?: string;
}

/** Print the profile, its file, and its verdict; a failed verdict fails the command. */
function report(
  out: Output,
  file: string,
  profile: { verdict: { ok: boolean; reasons: string[] } },
  lines: string[],
): void {
  out.note(`wrote ${file}`);
  const verdict = profile.verdict.ok
    ? out.colors.success('calibrated')
    : out.colors.error('calibration failed:');
  out.result(
    { ...profile, file },
    [
      ...lines,
      `${verdict} ${out.colors.path(file)}`,
      ...profile.verdict.reasons.map((reason) => `  ${reason}`),
    ].join('\n'),
  );
  if (!profile.verdict.ok) {
    process.exitCode = EXIT_CHECK_FAILED;
  }
}

export function registerCalibrate(program: Command): void {
  program
    .command('calibrate')
    .description(
      'film a page of known motion through a backend’s camera and write the camera’s profile',
    )
    .addOption(
      new Option('--backend <name>', 'the backend to calibrate')
        .choices([...BACKENDS])
        .default('chrome'),
    )
    .option(
      '--out <dir>',
      'where the runs and calibration.json go (default: out/calibrate/<backend>)',
    )
    .option(
      '--repeats <n>',
      'runs to take; their spread is the noise floor',
      integer,
      CALIBRATION_REPEATS,
    )
    .option('--from <dir>', 'measure the runs already in a calibration directory, filming none')
    .option('--no-overhead', 'skip the camera-off takes that measure the camera’s cost to the page')
    .option(
      '--chrome <path>',
      'Chrome executable (default: CHROME_PATH, then the usual install places)',
    )
    .addHelpText(
      'after',
      '\nExit status: 0 when the camera passed, 1 when it missed a control or fell below a floor.\n' +
        '`vidtk audit <take> --calibration <dir>/calibration.json` reads metrics against it.',
    )
    .action(async (opts: CalibrateOptions, command: Command) => {
      const { out } = context(command);
      const dir = opts.from ?? opts.out ?? join('out', 'calibrate', opts.backend);
      const file = join(dir, CALIBRATION_FILE);
      const log = (line: string): void => {
        out.note(line);
      };
      if (opts.backend === 'terminal') {
        const profile = calibrateTerminal({
          dir,
          repeats: opts.repeats,
          film: opts.from === undefined,
          log,
        });
        writeJsonAtomic(file, profile);
        report(out, file, profile, terminalProfileLines(profile));
        return;
      }
      let runs: number[] | undefined;
      if (opts.from === undefined) {
        const backend = guiBackend(opts.backend);
        if (backend === undefined) {
          throw new CliError(`this vidtk cannot film the ${opts.backend} backend`);
        }
        mkdirSync(dir, { recursive: true });
        out.note(`calibrating ${opts.backend} into ${dir}: ${String(opts.repeats)} runs`);
        const filmed = await filmCalibration({
          backend,
          dir,
          repeats: opts.repeats,
          scale: CALIBRATION_SCALE,
          ...(opts.chrome === undefined ? {} : { chrome: opts.chrome }),
          overhead: opts.overhead,
          log,
        });
        runs = filmed.map((each) => each.run);
      }
      const profile = await profileCalibration(dir, runs, log);
      writeJsonAtomic(file, profile);
      report(out, file, profile, guiProfileLines(profile));
    });
}
