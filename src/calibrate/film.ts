/**
 * Film the calibration stage: serve `stage/calibrate.html` from the installed package,
 * take the calibration scenario (src/calibrate/scenario.ts) through a GUI backend's
 * real-time camera, and save the page's own record of what it drew
 * (`window.vidtkCalibration.snapshot()`) before the engine closes. Between takes with the
 * camera, a take with none records the page's frame times for the camera's overhead, so
 * the two kinds alternate and drift in the machine falls on both.
 *
 * A calibration directory holds, for each repeat `n` (from 1):
 *
 * - `run-<n>.take/`: the take, as `vidtk take` writes one;
 * - `run-<n>.snapshot.json`: the page's snapshot at the take's end;
 * - `run-<n>-off.take/` and `run-<n>-off.snapshot.json`: the camera-off take;
 *
 * and the scenarios filmed, `calibrate.yaml` and `overhead.yaml`. Nothing in it is needed
 * once `calibration.json` is written, and `vidtk calibrate --from` measures it again.
 */

import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { stringify } from 'yaml';
import type { GuiBackend } from '../backends/camera.js';
import { writeFileAtomic, writeJsonAtomic } from '../core/fsutil.js';
import { STAGE_DIR } from '../core/paths.js';
import { guiTake, type GuiTakeReceipt } from '../gui/take.js';
import { requestPath } from '../render/server.js';
import { loadAnyScenario } from '../scenario/load.js';
import { CALIBRATION_PAGE, calibrationDocument, overheadDocument } from './scenario.js';

/** How long the page's snapshot may take to read: it holds every frame since load. */
const SNAPSHOT_BOUND_MS = 10_000;

/** The files of one repeat in a calibration directory. */
export const runFiles = (
  dir: string,
  run: number,
  camera: 'on' | 'off',
): { take: string; snapshot: string } => {
  const stem = join(dir, `run-${String(run)}${camera === 'off' ? '-off' : ''}`);
  return { take: `${stem}.take`, snapshot: `${stem}.snapshot.json` };
};

/** A server for the calibration page alone, on 127.0.0.1 at a free port. */
export async function serveCalibrationPage(): Promise<{ url: string; close(): Promise<void> }> {
  const file = join(STAGE_DIR, CALIBRATION_PAGE);
  let port = 0;
  const server = createServer((request, response) => {
    const asked = requestPath(request, port);
    if ('status' in asked) {
      response.writeHead(asked.status).end();
      return;
    }
    if (asked.path !== `/${CALIBRATION_PAGE}`) {
      response.writeHead(404).end();
      return;
    }
    readFile(file).then(
      (body) => {
        response.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
        });
        response.end(body);
      },
      () => response.writeHead(404).end(),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  port = typeof address === 'object' && address !== null ? address.port : 0;
  return {
    url: `http://127.0.0.1:${String(port)}/${CALIBRATION_PAGE}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}

export interface FilmOptions {
  backend: GuiBackend;
  dir: string;
  repeats: number;
  scale: number;
  /** The Chrome to run on the chrome backend, when the user named one (`--chrome`). */
  chrome?: string;
  /** Film a camera-off take after each camera take, for the camera's overhead. */
  overhead: boolean;
  log: (line: string) => void;
}

/** What one repeat filmed. */
export interface FilmedRun {
  run: number;
  receipt: GuiTakeReceipt;
  off: GuiTakeReceipt | null;
}

/** Write a scenario document as YAML where the takes can read it, and load it. */
function scenarioFile(dir: string, name: string, document: Record<string, unknown>): string {
  const file = join(dir, name);
  writeFileAtomic(
    file,
    `# Written by vidtk calibrate for this calibration; the page's address is its own.\n${stringify(document)}`,
  );
  return file;
}

/** Take the calibration scenario `repeats` times, with a camera-off take after each. */
export async function filmCalibration(options: FilmOptions): Promise<FilmedRun[]> {
  const { backend, dir, repeats, scale, log } = options;
  const name = backend.name;
  const server = await serveCalibrationPage();
  const runs: FilmedRun[] = [];
  try {
    const takeFile = scenarioFile(
      dir,
      'calibrate.yaml',
      calibrationDocument(server.url, name, scale),
    );
    const offFile = scenarioFile(dir, 'overhead.yaml', overheadDocument(server.url, name, scale));
    const film = async (
      file: string,
      run: number,
      camera: 'on' | 'off',
    ): Promise<GuiTakeReceipt> => {
      const loaded = loadAnyScenario(file);
      if (loaded.backend === 'terminal') {
        throw new Error(`${file} is not a GUI scenario`);
      }
      const files = runFiles(dir, run, camera);
      log(`run ${String(run)} of ${String(repeats)}, camera ${camera}`);
      // Chrome as named, else the backend's own; the macOS host as `macos.host` names it.
      const executable =
        name === 'chrome' ? options.chrome : (loaded.scenario.resolvedHost ?? undefined);
      return guiTake(loaded.scenario, {
        out: files.take,
        backend,
        ...(executable === undefined ? {} : { executable }),
        log: (line) => {
          log(`  ${line}`);
        },
        beforeClose: async (page) => {
          const snapshot = await page.evaluate<unknown>(
            'window.vidtkCalibration.snapshot()',
            SNAPSHOT_BOUND_MS,
          );
          writeJsonAtomic(files.snapshot, snapshot);
        },
      });
    };
    for (let run = 1; run <= repeats; run++) {
      const receipt = await film(takeFile, run, 'on');
      const off = options.overhead ? await film(offFile, run, 'off') : null;
      runs.push({ run, receipt, off });
    }
  } finally {
    await server.close();
  }
  return runs;
}
