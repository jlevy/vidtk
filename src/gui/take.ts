/**
 * A GUI take: drive the real page with trusted input in real time, film it without a
 * cursor, and keep an event track on the page's clock. The take is never time-scaled.
 *
 * Ported from gui-demo's `take.mjs`, for any registered backend (src/backends/registry.ts):
 * the backend opens the engine and names the camera, and everything else (the driver, the
 * track, the text scans, the receipt) is shared. A take writes `track.jsonl`, `frames/`,
 * and `receipt.json` into its directory (src/core/track.ts), and fails if a target was
 * missing or a wait fell back to its bound.
 *
 * After the camera stops, every camera's frames go through the same pass
 * (`pruneRepeatedFrames`, src/core/frames.ts): a frame whose decoded picture repeats the
 * one before is deleted, and each kept frame records its picture's hash.
 *
 * Once the engine has closed, a backend may audit the whole take (`GuiBackend.audit`): the
 * macOS backend fails a take in which one of its processes asked macOS for a privacy
 * permission.
 */

import { createHash } from 'node:crypto';
import {
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { cpus, loadavg, platform, arch } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { settingsRecord } from '../backends/terminal/take.js';
import type { Camera, Capture, GuiBackend } from '../backends/camera.js';
import { Driver, profiles, type ClockSync } from '../backends/chrome/driver.js';
import type { Session } from '../backends/transport.js';
import { resolveStageImage } from '../core/check.js';
import { CliError } from '../core/errors.js';
import { pruneRepeatedFrames } from '../core/frames.js';
import { writeFileAtomic, writeJsonAtomic } from '../core/fsutil.js';
import { type Provenance, provenance, sourceName, sourceState } from '../core/provenance.js';
import type { Source } from '../core/settings.js';
import { TRACK_VERSION, Track } from '../core/track.js';
import { METRICS_FILE } from '../measure/take.js';
import { allowlistedEnv } from '../core/env.js';
import {
  type GuiScenario,
  type GuiStep,
  guiStepHold,
  resolveCamera,
  resolveWarmup,
  stepsFor,
} from '../scenario/gui.js';
import { onStop } from './lifecycle.js';
import { runSetup, startServer } from './setup.js';

/** A step's input verb and its argument, as the track and the receipt name them. */
function describe(step: GuiStep): { verb: string; argument: string } {
  for (const verb of ['click', 'hover', 'type'] as const) {
    const argument = step[verb];
    if (argument !== undefined) {
      return { verb, argument };
    }
  }
  if (step.key !== undefined) {
    return { verb: 'key', argument: typeof step.key === 'string' ? step.key : step.key.hold };
  }
  if (step.scroll !== undefined) {
    return { verb: 'scroll', argument: `${step.scroll.over} by ${String(step.scroll.by)}` };
  }
  if (step.callout !== undefined) {
    const label =
      step.callout === 'out'
        ? 'out'
        : typeof step.callout === 'string'
          ? step.callout
          : (step.callout.title ?? step.callout.wordmark ?? step.callout.body ?? '');
    return { verb: 'callout', argument: label };
  }
  return { verb: 'wait', argument: '' };
}

/**
 * Run `scan` every `everyMs` while `pending` is unsettled. Settles as `pending` does,
 * after any scan in flight ends, or rejects as soon as a scan fails.
 */
export async function scanWhile<T>(
  pending: Promise<T>,
  scan: () => Promise<void>,
  everyMs: number,
): Promise<T> {
  const state = { settled: false, wake: (): void => undefined };
  const settledNow = (): boolean => state.settled;
  const done = pending.finally(() => {
    state.settled = true;
    state.wake();
  });
  const scanning = (async (): Promise<void> => {
    while (!state.settled) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, everyMs);
        state.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      // The wait above may have ended because `pending` settled.
      if (!settledNow()) {
        await scan();
      }
    }
  })();
  const [result] = await Promise.all([done, scanning]);
  return result;
}

const round = (ms: number): number => Math.round(ms * 1000) / 1000;

/** One step's outcome, as the receipt and the track's `wait` record keep it. */
export interface StepResult {
  step: number;
  label?: string;
  verb: string;
  argument: string;
  wait: string | null;
  ok: boolean;
  first_change_ms?: number | null;
  ready_ms?: number | null;
  still_ms?: number | null;
  frames?: number;
  failing?: string[];
}

export interface WarmupReceipt {
  steps: number;
  reload: boolean;
  seconds: number;
}

export interface GuiTakeReceipt {
  kind: 'vidtk.gui-take';
  track_version: number;
  ok: boolean;
  failures: string[];
  title: string;
  scenario: string;
  targets: string;
  backend: string;
  window: GuiScenario['window'] & { scale: number };
  overlays: boolean;
  busy_selectors: string[];
  seeds: { pointer: number; typing: number };
  captions: { min_seconds: number };
  camera: Record<string, unknown>;
  frames: { captured: number; kept: number; bytes_before: number; bytes_after: number };
  clock: (ClockSync & { epoch_ms: number | null }) | null;
  engine?: Record<string, unknown>;
  capture_host?: string;
  warmup?: WarmupReceipt;
  duration_seconds: number;
  steps: StepResult[];
  /** Every setting the scenario resolved, each with where its value came from. */
  settings: Record<string, { value: unknown; source: Source }>;
  /** Names, never values, of the variables the setup and server saw besides the scenario's. */
  env_passed: string[];
  tools: Record<string, string>;
  machine: { platform: string; cpus: number; loadavg: number[] };
  provenance: Provenance;
}

export interface GuiTakeOptions {
  /** The take's directory, which may already contain an earlier vidtk take. */
  out: string;
  backend: GuiBackend;
  /** The engine to run, when the user named one (`--chrome`). */
  executable?: string;
  /** Set false (`--no-warmup`) to skip the scenario's off-camera warmup steps. */
  warmup?: boolean;
  log?: (line: string) => void;
}

/** The take directory's receipt. */
export const takeReceiptPath = (takeDir: string): string => join(takeDir, 'receipt.json');

/**
 * The files a take directory may hold besides `frames/`: what a take writes, and the
 * metrics `vidtk audit` writes into it. A retake replaces the whole directory, so the
 * metrics of the take it replaces go with it.
 */
const TAKE_FILES: readonly string[] = ['receipt.json', 'track.jsonl', 'failure.png', METRICS_FILE];

/** Only directories and files a GUI take produced can be replaced on a retake. */
function takeDestination(out: string): 'absent' | 'empty' | 'take' {
  const stat = lstatSync(out, { throwIfNoEntry: false });
  if (stat === undefined) {
    return 'absent';
  }
  const refuse = (): never => {
    throw new CliError(
      `cannot replace ${out}: choose an empty directory or an existing vidtk GUI take`,
    );
  };
  if (!stat.isDirectory()) {
    return refuse();
  }
  const dir = realpathSync(out);
  const cwd = realpathSync(process.cwd());
  if (dir === sep || cwd === dir || cwd.startsWith(dir + sep)) {
    return refuse();
  }
  const entries = readdirSync(out, { withFileTypes: true });
  if (entries.length === 0) {
    return 'empty';
  }
  for (const entry of entries) {
    if (entry.name === 'frames' && entry.isDirectory()) {
      const frames = readdirSync(join(out, 'frames'), { withFileTypes: true });
      if (
        frames.every(
          (frame) =>
            frame.isFile() &&
            /^(?:\d{6,}\.(?:png|jpg)|title-\d{3,}\.png|asset-[0-9a-f]{12}\.(?:png|svg|webp|jpe?g))$/.test(
              frame.name,
            ),
        )
      ) {
        continue;
      }
    }
    if (!entry.isFile() || !TAKE_FILES.includes(entry.name)) {
      return refuse();
    }
  }
  if (!entries.some((entry) => entry.name === 'receipt.json')) {
    return refuse();
  }
  try {
    const receipt = JSON.parse(
      readFileSync(takeReceiptPath(out), 'utf8'),
    ) as Partial<GuiTakeReceipt> | null;
    if (
      receipt?.kind === 'vidtk.gui-take' &&
      typeof receipt.ok === 'boolean' &&
      typeof receipt.track_version === 'number'
    ) {
      return 'take';
    }
  } catch (error) {
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
  }
  return refuse();
}

/** Run one GUI take of `scenario` on `backend` into `out`. */
export async function guiTake(
  scenario: GuiScenario,
  options: GuiTakeOptions,
): Promise<GuiTakeReceipt> {
  const out = resolve(options.out);
  takeDestination(out);
  mkdirSync(dirname(out), { recursive: true });
  const staged = mkdtempSync(join(dirname(out), `.${basename(out)}.vidtk-`));
  let keepStaged = false;
  const removeStaging = onStop(() => {
    if (!keepStaged) {
      rmSync(staged, { recursive: true, force: true });
    }
  });
  try {
    const receipt = await recordGuiTake(scenario, { ...options, out: staged });
    // Competing runs may film concurrently. Only one exchanges directories at a time.
    const lock = join(dirname(out), `.${basename(out)}.vidtk-publish`);
    try {
      mkdirSync(lock);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new CliError(
          `cannot publish ${out} while ${lock} exists; retry when the other take finishes, or inspect the lock after an interruption`,
          1,
          { cause: error },
        );
      }
      throw error;
    }
    try {
      const destination = takeDestination(out);
      if (!receipt.ok && destination === 'take') {
        keepStaged = true;
        throw new CliError(
          `retake failed: ${receipt.failures.join('; ')}\nkept the previous take at ${out}; see the failed attempt at ${staged}`,
          1,
        );
      }
      const previous = `${staged}.previous`;
      if (destination !== 'absent') {
        renameSync(out, previous);
      }
      try {
        if (destination !== 'absent') {
          takeDestination(previous);
        }
        renameSync(staged, out);
      } catch (error) {
        if (destination !== 'absent') {
          renameSync(previous, out);
        }
        throw error;
      }
      if (destination !== 'absent') {
        try {
          rmSync(previous, { recursive: true });
        } catch (error) {
          throw new CliError(
            `saved the new take at ${out}, but could not remove the previous directory ${previous}`,
            1,
            { cause: error },
          );
        }
      }
    } finally {
      rmdirSync(lock);
    }
    return receipt;
  } finally {
    await removeStaging();
  }
}

/** Identify the actual custom executable on this machine without exposing its path. */
function hostIdentity(file: string): string | undefined {
  try {
    const stat = statSync(file);
    if (stat.isFile()) {
      return createHash('sha256')
        .update([stat.dev, stat.ino, stat.size, stat.mtimeMs, stat.ctimeMs].join(':'))
        .digest('hex');
    }
  } catch {
    // A missing identity cannot qualify calibration. The backend reports launch errors.
  }
  return undefined;
}

/** Maximum wheel duration (seconds) during scenario-derived warmup so scrolls stay brisk. */
const WARMUP_MAX_SCROLL_SECONDS = 0.25;

/** Wait for every `opened` readiness wait on `scenario.map` to hold. */
async function waitOpened(driver: Driver, scenario: GuiScenario): Promise<void> {
  for (const reference of scenario.map.opened) {
    const waited = await driver.wait(reference, null);
    if (!waited.ok) {
      throw new CliError(
        `the page opened, but ${reference} did not hold: ${(waited.failing ?? []).join('; ')}`,
        1,
      );
    }
  }
}

/**
 * Run the scenario's off-camera browser warmup in the live filming window before the camera
 * starts, then cleanly reload `url` when `warmup.reload` is true.
 */
async function runWarmup(
  opened: Session,
  scenario: GuiScenario,
  backendName: GuiBackend['name'],
  log: (line: string) => void,
): Promise<WarmupReceipt | null> {
  const warmup = resolveWarmup(scenario, backendName);
  if (warmup === null || warmup.steps.length === 0) {
    return null;
  }
  const started = Date.now();
  const p = profiles(scenario);
  const driver = new Driver(opened, {
    map: scenario.map,
    pointer: { seed: scenario.pointer.seed, profile: p.pointer },
    typing: { seed: scenario.typing.seed, profile: { ...p.typing, wpm: 1200, sigma: 0 } },
    waitBoundMs: warmup.timeoutSeconds * 1000,
    stillFrames: scenario.wait.still_frames,
  });
  log(`warming up (${String(warmup.steps.length)} step${warmup.steps.length === 1 ? '' : 's'})`);
  for (const [index, step] of warmup.steps.entries()) {
    const { verb, argument } = describe(step);
    const label =
      `warmup ${String(index + 1)}/${String(warmup.steps.length)} ${verb} ${argument}`.trim();
    let mark: number | null = null;
    let heldKey: { name: string; seconds: number } | null = null;
    const pointed = step.click ?? step.hover;
    if (pointed !== undefined) {
      const target = await driver.locate(pointed);
      await driver.park(target.point);
      if (step.click !== undefined) {
        mark = await driver.mark();
        await driver.press();
      }
    } else if (step.key !== undefined) {
      if (typeof step.key === 'string') {
        mark = await driver.mark();
        await driver.key(step.key);
      } else {
        mark = await driver.mark();
        heldKey = { name: step.key.hold, seconds: warmup.fromScenario ? 0 : step.key.seconds };
        await driver.keyDown(heldKey.name);
      }
    } else if (step.type !== undefined) {
      mark = await driver.type(step.type);
    } else if (step.scroll !== undefined) {
      const target = await driver.locate(step.scroll.over);
      if (step.scroll.move_pointer !== false) {
        await driver.park(target.point);
      }
      mark = await driver.mark();
      const scrollSeconds = warmup.fromScenario
        ? Math.min(step.scroll.duration ?? 0.5, WARMUP_MAX_SCROLL_SECONDS)
        : step.scroll.duration;
      await driver.scroll(target.point, step.scroll.by, scrollSeconds);
    }
    const waitName = step.wait ?? (mark === null ? null : 'settled');
    try {
      let readyMs: number | null = null;
      if (waitName !== null) {
        const waited = await driver.wait(waitName, mark);
        if (!waited.ok) {
          const detail = waited.failing?.length ? `: ${waited.failing.join('; ')}` : '';
          throw new CliError(`${label}: wait ${waitName} fell back to its bound${detail}`, 1);
        }
        if (waited.input !== null && waited.ready != null) {
          readyMs = round(waited.ready - waited.input);
        }
      }
      log(`${label}${readyMs === null ? '' : `  ${String(readyMs)} ms`}`);
      if (heldKey !== null) {
        if (heldKey.seconds > 0) {
          await driver.clock.sleepUntil(driver.clock.now() + heldKey.seconds * 1000);
        }
        const toRelease = heldKey.name;
        heldKey = null;
        await driver.keyUp(toRelease);
        await driver.wait('still', null);
      }
    } finally {
      if (heldKey !== null) {
        await driver.keyUp(heldKey.name).catch(() => undefined);
      }
    }
    if (!warmup.fromScenario && step.hold !== undefined && step.hold > 0) {
      await driver.clock.sleepUntil(driver.clock.now() + step.hold * 1000);
    }
  }
  if (warmup.reload) {
    log(`reloading ${scenario.resolvedUrl}`);
    await driver.reopen(scenario.resolvedUrl);
    await waitOpened(driver, scenario);
  } else {
    // Discard every input, busy state, and request logged during off-camera warmup so none
    // of it leaks into the filmed take's track.jsonl.
    await driver.drain();
  }
  const seconds = round((Date.now() - started) / 1000);
  log(`warmup ok (${String(warmup.steps.length)} steps, ${seconds.toFixed(1)} s)`);
  return { steps: warmup.steps.length, reload: warmup.reload, seconds };
}

/** Copy an image asset referenced by a scenario into `frames/` so the take is self-contained. */
function stageAsset(
  rawPath: string,
  scenarioDir: string,
  framesDir: string,
  where: string,
): string {
  const checked = resolveStageImage(rawPath, scenarioDir, where);
  if (!checked.ok) {
    throw new CliError(checked.problem);
  }
  const data = readFileSync(checked.path);
  const hash = createHash('sha256').update(data).digest('hex').slice(0, 12);
  const file = `asset-${hash}${checked.ext}`;
  mkdirSync(framesDir, { recursive: true });
  writeFileAtomic(join(framesDir, file), data);
  return file;
}

async function recordGuiTake(
  scenario: GuiScenario,
  options: GuiTakeOptions,
): Promise<GuiTakeReceipt> {
  const { backend, out } = options;
  const executable = backend.name === 'macos' ? options.executable : undefined;
  const customHost = executable === undefined ? undefined : hostIdentity(executable);
  const state = sourceState(dirname(scenario.file));
  const log = options.log ?? ((): void => undefined);
  const spec = resolveCamera(backend.name, scenario.video.camera);
  const camera: Camera | null = backend.camera(spec);
  const framesDir = join(out, 'frames');
  const scenarioDir = dirname(scenario.file);
  const stagedTitleBarMark =
    scenario.stage.title_bar_mark === null
      ? undefined
      : {
          file: stageAsset(
            scenario.stage.title_bar_mark,
            scenarioDir,
            framesDir,
            `${scenario.file} stage.title_bar_mark`,
          ),
          height: scenario.stage.title_bar_mark_height,
        };
  const window = {
    width: scenario.window.width,
    height: scenario.window.height,
    scale: scenario.video.scale,
    theme: scenario.window.theme,
  };

  runSetup(scenario, log);
  const server = await startServer(scenario, log);
  const failures: string[] = [];
  const stepResults: StepResult[] = [];
  let track: Track | null = null;
  let capture: Capture | null = null;
  let clock: ClockSync | null = null;
  let engine: Record<string, unknown> | null = null;
  let warmupReceipt: WarmupReceipt | null = null;
  let session: Session | null = null;
  let closeSession: (() => Promise<void>) | null = null;
  const startMs = Date.now();
  try {
    log(`opening ${backend.name}`);
    const opened = await backend.open({
      window,
      camera,
      ...(options.executable === undefined ? {} : { executable: options.executable }),
      onProgress: log,
    });
    session = opened;
    closeSession = onStop(() => opened.close());
    const p = profiles(scenario);
    const makeDriver = (): Driver =>
      new Driver(opened, {
        map: scenario.map,
        pointer: { seed: scenario.pointer.seed, profile: p.pointer },
        typing: { seed: scenario.typing.seed, profile: p.typing },
        waitBoundMs: scenario.wait.timeout * 1000,
        stillFrames: scenario.wait.still_frames,
      });
    let driver = makeDriver();
    const scanMs = scenario.wait.scan_interval * 1000;
    try {
      await driver.install();
      await driver.open(scenario.resolvedUrl);
      await waitOpened(driver, scenario);
      warmupReceipt =
        options.warmup === false ? null : await runWarmup(opened, scenario, backend.name, log);
      if (warmupReceipt !== null) {
        // Fresh driver so the filmed take starts with untouched pointer/typing RNG seeds.
        driver = makeDriver();
      }
      const [startX, startY] = scenario.pointer.start;
      await driver.park({
        x: Math.round(window.width * startX),
        y: Math.round(window.height * startY),
      });
      await driver.wait('still', null);
      clock = await driver.syncClock();
      if (camera !== null) {
        await camera.start(opened, framesDir, driver);
      }
      const taken = new Track(driver.clock.pageNow());
      track = taken;
      const steps = stepsFor(scenario, backend.name);
      /** Move everything logged so far, by the page and by the driver, onto the track. */
      const drain = async (step?: number): Promise<void> => {
        const logged = await driver.drain();
        const owner = step === undefined ? {} : { step };
        for (const { at, ...sent } of logged.sent) {
          taken.add(at, 'sent', { ...owner, ...sent });
        }
        for (const { t, seen, ...input } of logged.inputs) {
          taken.add(t, 'input', { ...owner, ...input, seen_ms: round(seen - t) });
        }
        for (const { t, read, ...frame } of logged.frames) {
          taken.add(t, 'page', { ...frame, read_ms: round(read - t) });
        }
        for (const { t, ...region } of logged.regions) {
          taken.add(t, 'region', { ...region });
        }
        for (const { t, ...busy } of logged.busy) {
          taken.add(t, 'busy', { ...busy });
        }
        for (const { t, ...fetched } of logged.fetches) {
          taken.add(t, 'request', { ...fetched });
        }
      };
      let lastText = '';
      /**
       * Put what a viewer could read now on the track, for the hygiene check. The scans made
       * while a wait or the tail runs add a dump only when the text changed.
       */
      const noteText = async (step: number, when: string, ifChanged = false): Promise<void> => {
        const at = driver.clock.pageNow();
        const seen = await driver.visibleText();
        const key = `${seen.title}\n${seen.text}`;
        if (ifChanged && key === lastText) {
          return;
        }
        lastText = key;
        taken.add(at, 'text', { step, when, ...seen });
      };
      await drain();
      await noteText(-1, 'start');
      await driver.clock.sleepUntil(driver.clock.now() + scenario.lead_in * 1000);

      for (const [index, step] of steps.entries()) {
        const { verb, argument } = describe(step);
        const label = `step ${index + 1}/${steps.length} ${verb} ${argument}`.trim();
        const hold = guiStepHold(scenario, step);
        taken.add(driver.clock.pageNow(), 'step', {
          step: index,
          phase: 'begin',
          verb,
          argument,
          ...(step.label === undefined ? {} : { label: step.label }),
          ...(step.wait === undefined ? {} : { wait: step.wait }),
          hold,
          ...(typeof step.key === 'object' ? { held_seconds: step.key.seconds } : {}),
        });
        if (step.chapter !== undefined) {
          taken.add(driver.clock.pageNow(), 'chapter', { step: index, title: step.chapter });
        }
        if (step.caption !== undefined) {
          taken.add(driver.clock.pageNow(), 'caption', { step: index, text: step.caption });
        }
        if (step.callout !== undefined) {
          const fadeIn =
            typeof step.callout === 'object'
              ? (step.callout.fade_in ?? step.callout.fade)
              : undefined;
          // A frame-0 title card (`lead_in: 0` with `fade_in: 0` on step 0) anchors at t = 0
          // so the opening frame never flashes the app underneath.
          const calloutAtMs =
            index === 0 && scenario.lead_in === 0 && fadeIn === 0
              ? taken.epochMs
              : driver.clock.pageNow();
          if (step.callout === 'out') {
            taken.add(calloutAtMs, 'callout', { step: index, out: true });
          } else if (typeof step.callout === 'string') {
            taken.add(calloutAtMs, 'callout', { step: index, title: step.callout });
          } else {
            const { image, ...rest } = step.callout;
            const stagedImage =
              image === undefined
                ? undefined
                : stageAsset(
                    image,
                    scenarioDir,
                    framesDir,
                    `${scenario.file} step ${String(index + 1)} callout.image`,
                  );
            taken.add(calloutAtMs, 'callout', {
              step: index,
              ...rest,
              ...(stagedImage === undefined ? {} : { image: stagedImage }),
            });
          }
        }
        if (step.zoom === 'out') {
          taken.add(driver.clock.pageNow(), 'zoom', { step: index, out: true });
        }
        let mark: number | null = null;
        let heldKey: { name: string; seconds: number } | null = null;
        const pointed = step.click ?? step.hover;
        if (pointed !== undefined) {
          const target = await driver.locate(pointed);
          taken.add(driver.clock.pageNow(), 'target', { step: index, name: pointed, ...target });
          await driver.hover(target);
          if (step.click !== undefined) {
            mark = await driver.mark();
            await driver.press();
          }
        } else if (step.key !== undefined) {
          if (typeof step.key === 'string') {
            if (step.key === 'Enter' && steps[index - 1]?.type !== undefined) {
              await driver.pauseBeforeEnter();
            }
            mark = await driver.mark();
            await driver.key(step.key);
          } else {
            mark = await driver.mark();
            heldKey = { name: step.key.hold, seconds: step.key.seconds };
            await driver.keyDown(heldKey.name);
          }
        } else if (step.type !== undefined) {
          mark = await driver.type(step.type);
        } else if (step.scroll !== undefined) {
          const target = await driver.locate(step.scroll.over);
          taken.add(driver.clock.pageNow(), 'target', {
            step: index,
            name: step.scroll.over,
            ...target,
          });
          if (step.scroll.move_pointer !== false) {
            await driver.hover(target);
          }
          mark = await driver.mark();
          await driver.scroll(target.point, step.scroll.by, step.scroll.duration);
        }
        // Hover only waits when the step names a wait. Actions that send input wait
        // for `settled` by default.
        const waitName = step.wait ?? (mark === null ? null : 'settled');
        let result: StepResult = {
          step: index,
          ...(step.label === undefined ? {} : { label: step.label }),
          verb,
          argument,
          wait: waitName,
          ok: true,
        };
        try {
          if (waitName !== null) {
            const waited = await scanWhile(
              driver.wait(waitName, mark),
              () => noteText(index, 'during-wait', true),
              scanMs,
            );
            const from = waited.input;
            const since = (at: number | null | undefined): number | null =>
              from === null || at === null || at === undefined ? null : round(at - from);
            result = {
              ...result,
              ok: waited.ok,
              first_change_ms: since(waited.first_change),
              ready_ms: since(waited.ready),
              still_ms: since(waited.resolved),
              frames: waited.frames,
              ...(waited.ok ? {} : { failing: waited.failing ?? [] }),
            };
            taken.add(waited.resolved, 'wait', { ...result });
            if (!waited.ok) {
              failures.push(`${label}: wait ${waitName} fell back to its bound`);
            }
          }
          stepResults.push(result);
          log(`${label}${result.ready_ms == null ? '' : `  ${String(result.ready_ms)} ms`}`);
          if (failures.length > 0) {
            break;
          }
          if (typeof step.zoom === 'object') {
            const target = await driver.locate(step.zoom.to);
            taken.add(driver.clock.pageNow(), 'zoom', {
              step: index,
              to: step.zoom.to,
              scale: step.zoom.scale ?? scenario.zoom.scale,
              rect: target.rect,
            });
          }
          await noteText(index, 'after-wait');
          if (heldKey !== null) {
            await scanWhile(
              driver.clock.sleepUntil(driver.clock.now() + heldKey.seconds * 1000),
              () => noteText(index, 'during-hold', true),
              scanMs,
            );
            const toRelease = heldKey.name;
            heldKey = null;
            await driver.keyUp(toRelease);
            await driver.wait('still', null);
          }
        } finally {
          if (heldKey !== null) {
            const toRelease = heldKey.name;
            heldKey = null;
            await driver.keyUp(toRelease).catch(() => undefined);
          }
        }
        if (hold > 0) {
          await driver.clock.sleepUntil(driver.clock.now() + hold * 1000);
          await noteText(index, 'after-hold');
        }
        await drain(index);
        taken.add(driver.clock.pageNow(), 'step', { step: index, phase: 'end' });
      }
      if (failures.length === 0) {
        // The tail is filmed, and a still is drawn at its end, so its text is scanned too.
        const last = steps.length - 1;
        await scanWhile(
          driver.clock.sleepUntil(driver.clock.now() + scenario.tail * 1000),
          () => noteText(last, 'during-tail', true),
          scanMs,
        );
        await noteText(last, 'end-of-tail');
      }
      await drain();
      taken.add(driver.clock.pageNow(), 'end', { ok: failures.length === 0 });
    } catch (error) {
      failures.push(error instanceof Error ? error.message : String(error));
    }
    if (failures.length > 0) {
      // What the page looked like when the take failed, for whoever fixes the scenario.
      try {
        const { data } = await opened.send('Page.captureScreenshot', { format: 'png' });
        writeFileAtomic(join(out, 'failure.png'), Buffer.from(data, 'base64'));
      } catch {
        // An engine that cannot answer has nothing to show.
      }
    }
    if (camera !== null) {
      try {
        capture = await camera.stop();
        if (capture.frames.length === 0) {
          failures.push(
            `camera ${camera.name} captured 0 frames` +
              (backend.name === 'macos' ? ' (ensure the macOS display is awake and unlocked)' : ''),
          );
        }
      } catch (error) {
        failures.push(`camera: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (backend.after !== undefined) {
      engine = await backend.after(opened).catch(() => null);
    }
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
  } finally {
    await closeSession?.();
    await server?.stop();
  }
  if (session !== null && backend.audit !== undefined) {
    log(`auditing the ${backend.name} take`);
    try {
      const audit = await backend.audit(session, { start_ms: startMs, end_ms: Date.now() });
      engine = { ...engine, ...audit.record };
      failures.push(...audit.failures);
    } catch (error) {
      failures.push(`audit: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  let pruned = { captured: 0, kept: 0, bytes_before: 0, bytes_after: 0 };
  if (track !== null && capture !== null) {
    log(`hashing ${capture.frames.length} frames`);
    const kept = await pruneRepeatedFrames(framesDir, capture.frames);
    pruned = {
      captured: capture.frames.length,
      kept: kept.kept.length,
      bytes_before: kept.bytes_before,
      bytes_after: kept.bytes_after,
    };
    // A camera's frame times are on the wall clock, or already on the page's.
    const wallAhead = capture.clock === 'page' ? 0 : (clock?.wall_ahead_ms ?? 0);
    for (const frame of kept.kept) {
      track.add(frame.wall_ms - wallAhead, 'frame', {
        index: frame.index,
        file: frame.file,
        bytes: frame.bytes,
        ...(frame.sha256 === undefined ? {} : { sha256: frame.sha256 }),
        picture: frame.picture,
      });
    }
    for (const bar of capture.windowFrame?.titleBars ?? []) {
      track.add(bar.wall_ms - wallAhead, 'title_bar', {
        file: bar.file,
        top: capture.windowFrame?.top,
      });
    }
  }
  const duration = track === null ? 0 : (track.sorted().at(-1)?.t ?? 0);
  const trackFile = join(out, 'track.jsonl');
  const receiptFile = takeReceiptPath(out);
  const sources = [
    scenario.file,
    ...(scenario.mapFile === scenario.file ? [] : [scenario.mapFile]),
  ];
  const captureHost =
    executable !== undefined && customHost !== undefined && hostIdentity(executable) === customHost
      ? { capture_host: customHost }
      : {};
  const about = {
    ...captureHost,
    ...(stagedTitleBarMark === undefined ? {} : { title_bar_mark: stagedTitleBarMark }),
    kind: 'vidtk.gui-take' as const,
    track_version: TRACK_VERSION,
    ok: failures.length === 0,
    failures,
    title: scenario.title,
    scenario: sourceName(scenario.file, state),
    targets: sourceName(scenario.mapFile, state),
    backend: backend.name,
    window,
    overlays: scenario.video.overlays,
    busy_selectors: scenario.map.busy,
    seeds: { pointer: scenario.pointer.seed, typing: scenario.typing.seed },
    captions: { min_seconds: scenario.captions.min_seconds },
    camera:
      camera === null
        ? { name: 'none', frames: 0 }
        : {
            name: camera.name,
            real_time: camera.realTime,
            frames: capture?.frames.length ?? 0,
            width: capture?.width ?? 0,
            height: capture?.height ?? 0,
            ...(capture?.stats ?? {}),
          },
    frames: pruned,
    clock:
      clock === null
        ? null
        : {
            epoch_ms: track?.epochMs ?? null,
            page_ahead_ms: round(clock.page_ahead_ms),
            round_trip_ms: round(clock.round_trip_ms),
            wall_ahead_ms: round(clock.wall_ahead_ms),
          },
    ...(engine === null ? {} : { engine }),
    ...(warmupReceipt === null ? {} : { warmup: warmupReceipt }),
    duration_seconds: Math.round(duration * 1000) / 1000,
    settings: settingsRecord(scenario.sources),
    env_passed: Object.keys(allowlistedEnv(process.env, scenario.pass_env))
      .filter((name) => !(name in scenario.env))
      .sort(),
    tools: {
      [backend.name === 'chrome' ? 'chrome' : 'engine']: session?.version ?? 'not started',
      node: process.version,
    },
    machine: {
      platform: `${platform()} ${arch()}`,
      cpus: cpus().length,
      loadavg: loadavg().map((load) => Math.round(load * 100) / 100),
    },
  };
  if (track !== null) {
    track.write(trackFile, { ...about, t: 0, kind: 'take' });
  }
  const receipt: GuiTakeReceipt = {
    ...about,
    steps: stepResults,
    provenance: provenance(receiptFile, state, {
      sources,
      outputs: track === null ? [] : [trackFile],
    }),
  };
  writeJsonAtomic(receiptFile, receipt);
  return receipt;
}
