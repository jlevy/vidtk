/** Exercise the app's capture settings on a bundled motion and blank-frame workload. */

import { lstatSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'node:http';
import type { Command } from 'commander';
import { stringify } from 'yaml';
import { CliError, EXIT_CHECK_FAILED } from '../../core/errors.js';
import { writeFileAtomic, writeJsonAtomic } from '../../core/fsutil.js';
import { STAGE_DIR } from '../../core/paths.js';
import { parseOverride } from '../../core/settings.js';
import { findProgram } from '../../core/tools.js';
import { guiTake } from '../../gui/take.js';
import {
  type Calibration,
  CALIBRATION_FILE,
  CALIBRATION_TITLE,
  CONTROL_TAKE,
  failedCalibration,
  inspectCalibration,
} from '../../measure/calibration.js';
import { requestPath, type StageServer } from '../../render/server.js';
import { parseGuiScenario } from '../../scenario/gui.js';
import { loadAnyScenario } from '../../scenario/load.js';
import { context } from '../lib/context.js';
import { engineOption, filmingBackend } from '../lib/gui.js';

interface Options {
  out?: string;
  from?: string;
  chrome?: string;
  set: string[];
}

async function calibrationPage(): Promise<StageServer> {
  const page = readFileSync(join(STAGE_DIR, 'calibration.html'));
  let port = 0;
  const server = createServer((req, res) => {
    const path = requestPath(req, port);
    if ('status' in path) {
      res.writeHead(path.status).end();
    } else if (path.path === '/') {
      res.writeHead(200, {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(page);
    } else {
      res.writeHead(404).end();
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  const address = server.address();
  if (address === null || typeof address === 'string') {
    server.close();
    throw new Error('could not open the calibration page');
  }
  port = address.port;
  return {
    url: `http://127.0.0.1:${String(port)}/`,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => {
          resolve();
        });
        server.closeAllConnections();
      }),
  };
}

async function record(scenarioFile: string, dir: string, opts: Options): Promise<Calibration> {
  const app = loadAnyScenario(scenarioFile, process.env, opts.set.map(parseOverride));
  if (app.backend === 'terminal') {
    throw new CliError('calibrate needs a Chrome or macOS GUI scenario');
  }
  if (lstatSync(dir, { throwIfNoEntry: false }) !== undefined) {
    throw new CliError(`${dir} already exists; choose a fresh --out directory`);
  }
  mkdirSync(dirname(dir), { recursive: true });
  mkdirSync(dir);
  try {
    const page = await calibrationPage();
    try {
      const document = {
        title: CALIBRATION_TITLE,
        url: page.url,
        window: app.scenario.window,
        macos: app.scenario.macos,
        video: {
          backend: app.backend,
          scale: app.scenario.video.scale,
          camera: app.scenario.video.camera,
          overlays: false,
        },
        steps: [
          { key: 'm', hold: 1.1 },
          { key: 'b', hold: 0.8 },
        ],
      };
      const file = join(dir, 'control.yaml');
      const control = parseGuiScenario(document, file);
      writeFileAtomic(file, stringify(document));
      await guiTake(control, {
        out: join(dir, CONTROL_TAKE),
        backend: filmingBackend(app.backend, control),
        ...engineOption(app.backend, app.scenario, opts.chrome),
      });
      return inspectCalibration(dir);
    } finally {
      await page.close();
    }
  } catch (error) {
    return failedCalibration([error instanceof Error ? error.message : String(error)]);
  }
}

export function registerCalibrate(program: Command): void {
  program
    .command('calibrate')
    .description('check whether a GUI capture observes known motion and blank-frame controls')
    .argument('[scenario]', 'the app scenario whose capture settings to use')
    .option('--out <dir>', 'fresh directory for the controls, take and report')
    .option('--from <dir>', 'read a retained calibration directory and print its report')
    .option('--chrome <path>', 'Chrome executable for the capture')
    .option(
      '--set <path=value>',
      'override an app scenario setting; repeatable',
      (value: string, previous: string[]) => [...previous, value],
      [],
    )
    .action(async (scenarioFile: string | undefined, opts: Options, command: Command) => {
      if (
        (scenarioFile === undefined && opts.from === undefined) ||
        (scenarioFile !== undefined && opts.from !== undefined) ||
        (scenarioFile !== undefined && opts.out === undefined) ||
        (opts.from !== undefined &&
          (opts.out !== undefined || opts.set.length > 0 || opts.chrome !== undefined))
      ) {
        throw new CliError('use calibrate <scenario> --out <fresh-dir> or calibrate --from <dir>');
      }
      findProgram('ffmpeg');
      const { out } = context(command);
      const dir = resolve(opts.from ?? opts.out ?? '');
      const result =
        scenarioFile === undefined
          ? inspectCalibration(dir)
          : await record(scenarioFile, dir, opts);
      const file = scenarioFile === undefined ? null : join(dir, CALIBRATION_FILE);
      if (file !== null) {
        writeJsonAtomic(file, result);
      }
      out.result(
        { ...result, file },
        [
          `calibration ${result.status} (${String(result.frames)} frames)`,
          `motion control: ${result.motion_changes === null ? 'unavailable' : String(result.motion_changes) + ' changes observed'}`,
          `blank control: ${result.blank_ms === null ? 'unavailable' : String(result.blank_ms) + ' ms observed'}`,
          ...result.reasons,
          ...(file === null ? [] : [`wrote ${file}`]),
        ].join('\n'),
      );
      if (result.status !== 'ready') {
        process.exitCode = EXIT_CHECK_FAILED;
      }
    });
}
