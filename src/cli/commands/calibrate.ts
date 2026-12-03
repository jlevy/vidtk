/**
 * `vidtk calibrate`: film a page of known motion (`stage/calibrate.html`) through a
 * backend's real-time camera, read every frame it kept, compare what the frames show with
 * what the page says it drew, and write the camera's profile, `calibration.json`. The
 * profile says what the camera delivers and how well it times it, whether it catches
 * hitches, a layout shift and a flash the page makes on cue, and how small a metric it
 * can resolve; `vidtk audit --calibration` reads metrics against it. The terminal backend
 * has no camera: its profile times the cast against a script that writes on a schedule.
 *
 * The profile scores how near the capture came to what the page drew, dimension by
 * dimension (src/measure/quality.ts); it passes or fails nothing. The command exits 0
 * whenever it writes a profile, 1 when no run could be filmed or measured or the profile
 * scores under a `--min-quality`, and 2 on a usage error. `--compare` reads two profiles
 * and says whether their scores held within their noise.
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Command, Option } from 'commander';
import { guiBackend } from '../../backends/registry.js';
import { filmCalibration } from '../../calibrate/film.js';
import { profileCalibration, readProfile } from '../../calibrate/measure.js';
import { compareLines, guiProfileLines } from '../../calibrate/report.js';
import { CALIBRATION_REPEATS, CALIBRATION_SCALE } from '../../calibrate/scenario.js';
import { calibrateTerminal, terminalProfileLines } from '../../calibrate/terminal.js';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { writeJsonAtomic } from '../../core/fsutil.js';
import { CALIBRATION_FILE } from '../../measure/calibration.js';
import {
  type CalibrationProfile,
  compareProfiles,
  type Dimension,
  parseMinQuality,
} from '../../measure/quality.js';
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
  minQuality: string[];
  compare?: string[];
}

const collect = (value: string, previous: string[]): string[] => [...previous, value];

/** The minimums asked for, checked before anything is filmed. */
function minimums(texts: readonly string[]): { dimension: Dimension | 'overall'; score: number }[] {
  return texts.map((text) => {
    const minimum = parseMinQuality(text);
    if (minimum === null) {
      throw new CliError(
        `--min-quality ${text}: expected a score out of 100, a grade (excellent, good, fair, poor), or <dimension>=either`,
      );
    }
    return minimum;
  });
}

/**
 * Print the profile and its file; a score under a minimum asked for fails the command,
 * after the profile is written and printed.
 */
function report(
  out: Output,
  file: string,
  profile: CalibrationProfile,
  lines: string[],
  wanted: readonly { dimension: Dimension | 'overall'; score: number }[],
): void {
  const short = wanted.flatMap(({ dimension, score }) => {
    const got =
      dimension === 'overall'
        ? profile.quality.score
        : (profile.quality.dimensions[dimension]?.score ?? null);
    return got !== null && got >= score
      ? []
      : [
          `${dimension} ${got === null ? 'not scored' : String(got)}, under the minimum of ${String(score)}`,
        ];
  });
  out.result(
    { ...profile, file, below_minimum: short },
    [
      ...lines,
      '',
      `wrote ${out.colors.path(file)}`,
      ...short.map((each) => `${out.colors.error('below minimum:')} ${each}`),
    ].join('\n'),
  );
  if (short.length > 0) {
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
    .option(
      '--min-quality <score>',
      'fail (exit 1) when the profile scores under this: 0 to 100, a grade, or <dimension>=either; repeatable',
      collect,
      [],
    )
    .option(
      '--compare <profiles...>',
      'compare two calibration.json files score by score against their noise, filming nothing',
    )
    .addHelpText(
      'after',
      '\nThe profile scores each dimension (delivery, timing, pacing, controls, fidelity, overhead,\n' +
        'stability) from 0 to 100 by how near the capture came to what the page drew.\n' +
        'Exit status: 0 when a profile was written, 1 when no run could be filmed or measured or\n' +
        'the profile scored under --min-quality, 2 on a usage error.\n' +
        '`vidtk audit <take> --calibration <dir>/calibration.json` reads metrics against it.',
    )
    .action(async (opts: CalibrateOptions, command: Command) => {
      const { out } = context(command);
      const wanted = minimums(opts.minQuality);
      if (opts.compare !== undefined) {
        if (opts.compare.length !== 2) {
          throw new CliError('--compare takes two calibration.json files: before and after');
        }
        const [before, after] = opts.compare as [string, string];
        const result = compareProfiles(readProfile(before), readProfile(after));
        out.result(
          { before, after, ...result },
          compareLines([before, after], result.drift, result.changes).join('\n'),
        );
        return;
      }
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
        report(out, file, profile, terminalProfileLines(profile), wanted);
        return;
      }
      let runs: number[] | undefined;
      const errors = new Map<number, string[]>();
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
        for (const each of filmed) {
          errors.set(each.run, each.errors);
        }
      }
      const profile = await profileCalibration(dir, runs, log, errors);
      writeJsonAtomic(file, profile);
      report(out, file, profile, guiProfileLines(profile), wanted);
    });
}
