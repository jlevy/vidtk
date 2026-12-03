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
 * - `run-<n>.take/`: the take, as `vidtk take` writes one, with the page's snapshot at
 *   the take's end inside it (`PAGE_RECORD_FILE`), so a take and the record of what its
 *   page drew are published or kept together;
 * - `run-<n>-off.take/`: the camera-off take, with its own page record;
 *
 * and the scenarios filmed, `calibrate.yaml` and `overhead.yaml`. Filming first removes
 * the runs and profile an earlier calibration left there, so every run read is this one's.
 * A take that fails is still published, with its receipt saying why, and the profile
 * records it as a failed run. Nothing in the directory is needed once `calibration.json`
 * is written, and `vidtk calibrate --from` measures it again.
 */

import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { stringify } from 'yaml';
import type { GuiBackend } from '../backends/camera.js';
import { writeFileAtomic, writeJsonAtomic } from '../core/fsutil.js';
import { STAGE_DIR } from '../core/paths.js';
import { guiTake, type GuiTakeReceipt, PAGE_RECORD_FILE } from '../gui/take.js';
import { CALIBRATION_FILE } from '../measure/calibration.js';
import { requestPath } from '../render/server.js';
import { loadAnyScenario } from '../scenario/load.js';
import { CALIBRATION_PAGE, calibrationDocument, overheadDocument } from './scenario.js';

/**
 * How long the page's snapshot may take to read: it holds every frame since load. A run of
 * the calibration scenario (about 22 s, 1,300 page frames, a 110 KB record) read in 6 to
 * 11 ms on 2026-12-02 at a load average of 15 on 10 cores. The bound is a thousand times
 * that, so only a page that has stopped answering reaches it; a record that grew with a
 * longer scenario would still read in well under a second.
 */
const SNAPSHOT_BOUND_MS = 10_000;

/** The files of one repeat in a calibration directory: its take, and the page's record in it. */
export const runFiles = (
  dir: string,
  run: number,
  camera: 'on' | 'off',
): { take: string; record: string } => {
  const take = join(dir, `run-${String(run)}${camera === 'off' ? '-off' : ''}.take`);
  return { take, record: join(take, PAGE_RECORD_FILE) };
};

/** A calibration directory's own entries: its runs' takes, and the profile. */
const RUN_TAKE = /^run-\d+(?:-off)?\.take$/;

/**
 * Remove the runs and profile an earlier calibration left in `dir`, so none is read as
 * this one's: a take whose run this calibration does not film again, a camera-off take
 * a `--no-overhead` calibration would leave beside a new camera take, or a profile of
 * runs no longer there. Only GUI takes (a `vidtk.gui-take` receipt) are removed; any
 * other entry of that name is left for the take to refuse.
 */
export function clearCalibration(dir: string): void {
  if (!existsSync(dir)) {
    return;
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.name === CALIBRATION_FILE && entry.isFile()) {
      rmSync(path);
    } else if (entry.isDirectory() && RUN_TAKE.test(entry.name)) {
      const receipt = join(path, 'receipt.json');
      let kind: unknown = null;
      try {
        kind = (JSON.parse(readFileSync(receipt, 'utf8')) as { kind?: unknown } | null)?.kind;
      } catch {
        // No receipt, or not JSON: not a take this removes.
      }
      if (kind === 'vidtk.gui-take') {
        rmSync(path, { recursive: true });
      }
    }
  }
}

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

/** What one repeat filmed: each take's receipt, or why it could not be taken at all. */
export interface FilmedRun {
  run: number;
  receipt: GuiTakeReceipt | null;
  off: GuiTakeReceipt | null;
  /** Why a take ended before it wrote a receipt; empty when both did. */
  errors: string[];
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

/**
 * Take the calibration scenario `repeats` times, with a camera-off take after each. A
 * take that fails is recorded and the next one taken, so one bad run does not cost the
 * others.
 */
export async function filmCalibration(options: FilmOptions): Promise<FilmedRun[]> {
  const { backend, dir, repeats, scale, log } = options;
  const name = backend.name;
  clearCalibration(dir);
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
        beforeClose: async (page, takeDir) => {
          const started = performance.now();
          const snapshot = await page.evaluate<unknown>(
            'window.vidtkCalibration.snapshot()',
            SNAPSHOT_BOUND_MS,
          );
          log(`  read the page's record in ${String(Math.round(performance.now() - started))} ms`);
          writeJsonAtomic(join(takeDir, PAGE_RECORD_FILE), snapshot);
        },
      });
    };
    for (let run = 1; run <= repeats; run++) {
      const errors: string[] = [];
      const attempt = async (
        file: string,
        camera: 'on' | 'off',
      ): Promise<GuiTakeReceipt | null> => {
        try {
          return await film(file, run, camera);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          errors.push(camera === 'on' ? message : `camera off: ${message}`);
          log(`  run ${String(run)}, camera ${camera}, failed: ${message}`);
          return null;
        }
      };
      const receipt = await attempt(takeFile, 'on');
      const off = options.overhead ? await attempt(offFile, 'off') : null;
      runs.push({ run, receipt, off, errors });
    }
  } finally {
    await server.close();
  }
  return runs;
}
