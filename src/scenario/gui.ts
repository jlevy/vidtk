/**
 * GUI scenarios: the settings (src/core/settings.ts) plus the page to open, the target
 * map, and the steps, for the `chrome` and `macos` backends. From Metabrowser's gui-demo
 * (`core/scenario.mjs`), whose verbs and target map are kept; its SoftSchema envelope is
 * not, and the window, seeds, captions, and hygiene rules are now settings.
 *
 * A scenario names targets and waits; the target map, one file per application or inline
 * in the scenario, turns the names into selectors and readiness conditions, so a UI change
 * is fixed in one place and a name the map lacks fails when the scenario loads, before
 * anything is filmed.
 */

import { dirname, isAbsolute, resolve } from 'node:path';
import { z } from 'zod';
import {
  CAMERA_NAMES,
  type CameraSpec,
  GUI_BACKENDS,
  type GuiBackendName,
} from '../backends/camera.js';
import { CliError } from '../core/errors.js';
import { CALLOUT_POSITIONS, CALLOUT_SIZES, CALLOUT_SURFACES } from '../core/overlays.js';
import {
  issueLines,
  type Override,
  type ResolvedSetting,
  SETTINGS_SHAPE,
  settingSources,
  videoSettings,
  withOverrides,
} from '../core/settings.js';
import {
  checkScenarioFormat,
  documentBackend,
  readDocument,
  SCENARIO_FORMATS,
} from './envelope.js';
import { expandVars } from './vars.js';

// ----------------------------------------------------------------------------- targets

const at = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)]);

/**
 * A target: a selector, or a selector with options, or an ARIA role and name inside a
 * container. `$1`, `$2`, ... are a reference's arguments.
 */
const TargetSpec = z.union([
  z.string().min(1),
  z.strictObject({
    selector: z.string().min(1),
    /** Which match, counting from 1 (after `text` filters them). */
    nth: z.string().optional(),
    /** Only the matches whose text, trimmed, is this, whatever its case. */
    text: z.string().min(1).optional(),
    /** Where in its rectangle to press, as fractions; the middle by default. */
    at: at.optional(),
    /**
     * A layer drawn over the target that takes its input and finds what is under the
     * pointer itself: a press that lands on it reaches the target.
     */
    under: z.string().min(1).optional(),
  }),
  z.strictObject({
    role: z.string().min(1),
    name: z.string().min(1),
    within: z.string().min(1),
    at: at.optional(),
  }),
]);

/**
 * A wait holds when every `present` selector matches, no `absent` selector does, no
 * `absent_visible` selector matches anything on screen, and each `text` pair's selector
 * matches an element whose text contains the pair's string, whatever its case.
 */
const WaitSpec = z.strictObject({
  present: z.array(z.string().min(1)).optional(),
  absent: z.array(z.string().min(1)).optional(),
  absent_visible: z.array(z.string().min(1)).optional(),
  text: z.array(z.tuple([z.string().min(1), z.string().min(1)])).optional(),
});

/** Names to selectors and readiness signals, for one application. */
export const TargetMapSchema = z.strictObject({
  /** The waits that must hold before a take starts. */
  opened: z.array(z.string().min(1)).default([]),
  targets: z.record(z.string(), TargetSpec).default({}),
  waits: z.record(z.string(), WaitSpec).default({}),
  /** Boxes whose movement counts as the page not standing still. */
  regions: z.record(z.string(), z.string().min(1)).default({}),
  /** States a viewer must never see filmed: placeholders, spinners, pending counts. */
  busy: z.array(z.string().min(1)).default([]),
  /** States that paint nothing but say a read is running. */
  reading: z.array(z.string().min(1)).default([]),
  /** Ambient live regions (activity meters, clocks, tickers) whose mutations and animations do not prevent wait stillness. */
  ambient: z.array(z.string().min(1)).default([]),
});
export type TargetMap = z.infer<typeof TargetMapSchema>;

// ------------------------------------------------------------------------------- steps

/** The verbs that send input. A step has at most one. */
export const ACTIONS = ['click', 'hover', 'type', 'key', 'scroll'] as const;

const Zoom = z.union([
  z.literal('out'),
  z.strictObject({
    to: z.string().min(1),
    /** The magnification; the `zoom.scale` setting when unset. */
    scale: z.number().min(1).max(4).optional(),
  }),
]);

const KeyHold = z.strictObject({
  /** The key to hold down, as `key:` names it (for example `Shift`). */
  hold: z.string().min(1),
  /** Seconds to keep the key held after its wait resolves, before releasing it. */
  seconds: z.number().positive().max(30),
});

const CalloutObject = z
  .strictObject({
    /** Optional path (relative to scenario) to a logo or icon image (`.png`, `.svg`, `.webp`, `.jpg`) drawn above the title. */
    image: z.string().min(1).optional(),
    /** Optional height in CSS pixels for `image` (defaults to 88 on full-stage cards, 36 on pane callouts). */
    image_height: z.number().positive().max(400).optional(),
    /** Short uppercase kicker label above the title. */
    eyebrow: z.string().min(1).optional(),
    /** Brand or product wordmark rendered in small caps in the primary ink color above the title. */
    wordmark: z.string().min(1).optional(),
    /** Heading text of the callout or title card. */
    title: z.string().min(1).optional(),
    /** Supporting description below the title. */
    body: z.string().min(1).optional(),
    /** Where on the window the callout sits; inherits `stage.callout_position` when unset. */
    position: z.enum(CALLOUT_POSITIONS).optional(),
    /** Surface style (`glass`, `light-glass`, `backdrop`, `scrim`, `solid`); inherits `stage.callout_surface` when unset. */
    surface: z.enum(CALLOUT_SURFACES).optional(),
    /** Typographic and pane scale (`small`, `medium`, `large`, `xlarge`); inherits `stage.callout_size` when unset. */
    size: z.enum(CALLOUT_SIZES).optional(),
    /** Corner radius in CSS pixels (0 for crisp square corners); inherits `stage.callout_radius` when unset. */
    radius: z.number().int().min(0).max(32).optional(),
    /** Seconds the callout stays visible (fades included); defaults to the step's end. */
    seconds: z.number().positive().max(60).optional(),
    /** Keep visible across following steps until `callout: out`, another callout, or the take's end. */
    persist: z.boolean().optional(),
    /** Seconds to fade in and out; inherits `stage.callout_fade` when unset. */
    fade: z.number().min(0).max(5).optional(),
    /** Seconds to fade in; overrides `fade` (0 starts at full opacity). */
    fade_in: z.number().min(0).max(5).optional(),
    /** Seconds to fade out; overrides `fade` (0 keeps an ending card visible through `hold_end`). */
    fade_out: z.number().min(0).max(5).optional(),
  })
  .refine((c) => c.wordmark !== undefined || c.title !== undefined || c.body !== undefined, {
    error: 'a callout needs at least `wordmark`, `title`, or `body`',
  })
  .refine((c) => !(c.persist === true && c.seconds !== undefined), {
    error: 'a callout cannot set both `persist: true` and `seconds`',
  });

const Callout = z.union([z.literal('out'), z.string().min(1), CalloutObject]);

const GuiStepSchema = z
  .strictObject({
    label: z.string().optional(),
    chapter: z.string().optional(),
    caption: z.string().optional(),
    callout: Callout.optional(),
    click: z.string().optional(),
    hover: z.string().optional(),
    type: z.string().min(1).optional(),
    key: z.union([z.string().min(1), KeyHold]).optional(),
    scroll: z
      .strictObject({
        over: z.string().min(1),
        by: z.number(),
        /** Seconds the wheel gesture lasts; default 0.5 s. */
        duration: z.number().positive().max(15).optional(),
        /** Move the pointer over the target before scrolling; false leaves it where it is. */
        move_pointer: z.boolean().optional(),
      })
      .optional(),
    wait: z.string().optional(),
    /** Seconds after the step's wait; the `hold` setting when unset. */
    hold: z.number().nonnegative().optional(),
    zoom: Zoom.optional(),
    /** Run this step only on one backend. */
    only: z.enum(GUI_BACKENDS).optional(),
  })
  .refine((step) => ACTIONS.filter((verb) => step[verb] !== undefined).length <= 1, {
    error: `a step has at most one of ${ACTIONS.join(', ')}`,
  });
export type GuiStep = z.infer<typeof GuiStepSchema>;

// ---------------------------------------------------------------------------- scenario

/**
 * A process the take starts before it opens the page and stops after: a static server, or
 * the application itself. It runs in the scenario's `cwd` with its allowlisted environment.
 */
const Server = z.strictObject({
  run: z.string().min(1),
  /** A URL that answers once the server is ready; polled until it does. */
  ready: z.url(),
  /** Seconds to wait for `ready` before the take fails. */
  timeout: z.number().positive().max(600).default(30),
});

/**
 * Off-camera browser warmup run in the filming window before the camera starts, so server
 * caches, lazy bundles, JIT compilation, fonts, and rendered views are warm before frame 0.
 */
const WarmupObject = z.strictObject({
  /** `'scenario'` walks `steps` off-camera, or give an explicit list of warmup steps. */
  steps: z.union([z.literal('scenario'), z.array(GuiStepSchema).min(1)]).default('scenario'),
  /** Reload `url` into a fresh document after warmup before filming starts (default true). */
  reload: z.boolean().default(true),
  /** Seconds a warmup wait may take before failing (defaults to `wait.timeout`). */
  timeout: z.number().positive().max(600).optional(),
});

const Warmup = z.union([z.boolean(), z.array(GuiStepSchema).min(1), WarmupObject]);
export type GuiWarmup = z.infer<typeof Warmup>;

/** The scenario fields that are not settings: what the take opens, prepares, and does. */
const GUI_FIELDS = {
  /** Self-describing scenario format identifier (for example `vidtk/v1.0`). */
  format: z.enum(SCENARIO_FORMATS).optional(),
  title: z.string().default(''),
  /** The page the take opens; `$VAR` and `${VAR}` expand from the environment. */
  url: z.string().min(1),
  /** The target map: a YAML file beside the scenario, or the map itself. */
  targets: z.union([z.string().min(1), TargetMapSchema]).prefault({}),
  server: Server.optional(),
  shell: z.string().default('/bin/bash'),
  cwd: z.string().default('.'),
  path: z.array(z.string()).default([]),
  env: z.record(z.string(), z.string()).default({}),
  pass_env: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'a variable name')).default([]),
  /** Commands run before the take, out of the film, in `cwd`. */
  setup: z.array(z.string()).default([]),
  /** Optional browser warmup run in the live window before the camera starts. */
  warmup: Warmup.optional(),
  steps: z.array(GuiStepSchema).min(1),
};

export const GuiScenarioSchema = z.strictObject({
  ...SETTINGS_SHAPE,
  video: videoSettings(z.enum(GUI_BACKENDS)),
  ...GUI_FIELDS,
});

export type GuiScenario = z.infer<typeof GuiScenarioSchema> & {
  /** Absolute path of the scenario file. */
  file: string;
  /** The target map, loaded, and the file it came from (the scenario for an inline map). */
  map: TargetMap;
  mapFile: string;
  /** Resolved working directory and PATH prefix, and the page to open, expanded. */
  resolvedCwd: string;
  resolvedPath: string[];
  resolvedUrl: string;
  /** The macOS host to run (`macos.host`), expanded and absolute; null for vidtk's own. */
  resolvedHost: string | null;
  /** Each setting's value and whether a flag, the file, or the default set it. */
  sources: ResolvedSetting[];
};

/** A target or wait as a step names it: `row(docs)` is the name `row` with one argument. */
export interface Reference {
  name: string;
  args: string[];
}

/**
 * Split `name(arg, arg)` into its name and arguments. An argument is taken as written,
 * with the spaces around it trimmed; none may hold a comma or a parenthesis.
 */
export function parseReference(reference: string): Reference {
  const match = /^([\w.-]+)(?:\((.*)\))?$/.exec(reference.trim());
  if (!match) {
    throw new CliError(`"${reference}" is not a name or name(argument)`);
  }
  const args = match[2] === undefined ? [] : match[2].split(',').map((arg) => arg.trim());
  return { name: match[1]!, args };
}

/** The waits the helper knows without a map. */
export const BUILT_IN_WAITS: readonly string[] = ['still', 'settled'];

function loadTargetMap(
  targets: string | TargetMap,
  scenarioFile: string,
): { map: TargetMap; mapFile: string } {
  if (typeof targets !== 'string') {
    return { map: targets, mapFile: scenarioFile };
  }
  const mapFile = resolve(dirname(scenarioFile), targets);
  const raw = readDocument(mapFile, 'target map');
  const result = TargetMapSchema.safeParse(raw ?? {});
  if (!result.success) {
    throw new CliError(`${mapFile}: invalid target map\n${issueLines(result.error)}`);
  }
  return { map: result.data, mapFile };
}

/** Check that every target and wait in `steps` is in the map, naming the step if not. */
function checkStepReferences(
  steps: readonly GuiStep[],
  prefix: string,
  map: TargetMap,
  file: string,
  mapFile: string,
): void {
  /** A reference's name, or an error naming where the reference is. */
  const nameOf = (reference: string, where: string): string => {
    try {
      return parseReference(reference).name;
    } catch (error) {
      throw new CliError(`${where}: ${(error as Error).message}`, undefined, { cause: error });
    }
  };
  // A map's own names only: `constructor` is no target, though every object inherits one.
  steps.forEach((step, index) => {
    const where = `${file}: ${prefix}.${index}`;
    const named: [string, string | undefined][] = [
      ['click', step.click],
      ['hover', step.hover],
      ['scroll.over', step.scroll?.over],
      ['zoom.to', typeof step.zoom === 'object' ? step.zoom.to : undefined],
    ];
    for (const [field, reference] of named) {
      if (
        reference !== undefined &&
        !Object.hasOwn(map.targets, nameOf(reference, `${where}.${field}`))
      ) {
        throw new CliError(`${where}.${field}: no target "${reference}" in ${mapFile}`);
      }
    }
    if (step.wait !== undefined) {
      const name = nameOf(step.wait, `${where}.wait`);
      if (!BUILT_IN_WAITS.includes(name) && !Object.hasOwn(map.waits, name)) {
        throw new CliError(`${where}.wait: no wait "${step.wait}" in ${mapFile}`);
      }
    }
  });
}

/** Check that every target and wait a scenario names is in the map, naming the step if not. */
function checkReferences(
  steps: readonly GuiStep[],
  warmup: GuiWarmup | undefined,
  map: TargetMap,
  file: string,
  mapFile: string,
): void {
  checkStepReferences(steps, 'steps', map, file, mapFile);
  if (Array.isArray(warmup)) {
    checkStepReferences(warmup, 'warmup', map, file, mapFile);
  } else if (typeof warmup === 'object' && Array.isArray(warmup.steps)) {
    checkStepReferences(warmup.steps, 'warmup.steps', map, file, mapFile);
  }
  for (const reference of map.opened) {
    let name: string;
    try {
      name = parseReference(reference).name;
    } catch (error) {
      throw new CliError(`${mapFile}: opened: ${(error as Error).message}`, undefined, {
        cause: error,
      });
    }
    if (!Object.hasOwn(map.waits, name)) {
      throw new CliError(`${mapFile}: opened: no wait "${reference}"`);
    }
  }
}

/** Validate a GUI scenario's document (already read from YAML or front matter). */
export function parseGuiScenario(
  raw: unknown,
  file: string,
  env: NodeJS.ProcessEnv = process.env,
  overrides: readonly Override[] = [],
): GuiScenario {
  checkScenarioFormat(raw, file);
  const backend = documentBackend(raw, file, overrides);
  if (backend === 'terminal') {
    throw new CliError(`${file}: a terminal scenario; set video.backend to chrome or macos`);
  }
  const result = GuiScenarioSchema.safeParse(withOverrides(raw, overrides));
  if (!result.success) {
    throw new CliError(`${file}: invalid scenario\n${issueLines(result.error)}`);
  }
  const scenario = result.data;
  const absolute = resolve(file);
  const { map, mapFile } = loadTargetMap(scenario.targets, absolute);
  checkReferences(scenario.steps, scenario.warmup, map, file, mapFile);
  const dir = dirname(absolute);
  const resolveFrom = (p: string): string => {
    const expanded = expandVars(p, env);
    return isAbsolute(expanded) ? expanded : resolve(dir, expanded);
  };
  return {
    ...scenario,
    file: absolute,
    map,
    mapFile,
    resolvedCwd: resolveFrom(scenario.cwd),
    resolvedPath: scenario.path.map(resolveFrom),
    resolvedUrl: expandVars(scenario.url, env),
    resolvedHost: scenario.macos.host === null ? null : resolveFrom(scenario.macos.host),
    sources: settingSources(scenario, raw, overrides),
  };
}

/** The settings a GUI take reads, which its receipt and `take --dry-run` show. */
export const GUI_TAKE_SETTINGS =
  /^(window\.\w+|typing\.\w+|pointer\.\w+|lead_in|hold|tail|video\.(backend|scale|camera\.\w+)|macos\.\w+|wait\.\w+|hygiene\.\w+|zoom\.scale)$/;

/** A step's hold: its own, or the scenario's `hold` setting. */
export function guiStepHold(scenario: { hold: number }, step: GuiStep): number {
  return step.hold ?? scenario.hold;
}

/** The steps a backend runs: those with no `only`, and those whose `only` names it. */
export function stepsFor(
  scenario: { steps: readonly GuiStep[] },
  backend: GuiBackendName,
): GuiStep[] {
  return scenario.steps.filter((step) => step.only === undefined || step.only === backend);
}

/** A resolved off-camera warmup plan for one backend, or null when warmup is disabled. */
export interface ResolvedWarmup {
  steps: GuiStep[];
  /** True when walking `scenario.steps` (skipping holds, non-action steps, and slow scrolls). */
  fromScenario: boolean;
  reload: boolean;
  timeoutSeconds: number;
}

const hasActionOrWait = (step: GuiStep): boolean =>
  step.wait !== undefined || ACTIONS.some((verb) => step[verb] !== undefined);

/** Resolve a scenario's `warmup` setting for `backend`, or null when warmup is off. */
export function resolveWarmup(
  scenario: Pick<GuiScenario, 'warmup' | 'steps' | 'wait'>,
  backend: GuiBackendName,
): ResolvedWarmup | null {
  const spec = scenario.warmup;
  if (spec === undefined || spec === false) {
    return null;
  }
  const filterBackend = (list: readonly GuiStep[]): GuiStep[] =>
    list.filter((step) => step.only === undefined || step.only === backend);
  if (spec === true) {
    return {
      steps: stepsFor(scenario, backend).filter(hasActionOrWait),
      fromScenario: true,
      reload: true,
      timeoutSeconds: scenario.wait.timeout,
    };
  }
  if (Array.isArray(spec)) {
    return {
      steps: filterBackend(spec),
      fromScenario: false,
      reload: true,
      timeoutSeconds: scenario.wait.timeout,
    };
  }
  return {
    steps:
      spec.steps === 'scenario'
        ? stepsFor(scenario, backend).filter(hasActionOrWait)
        : filterBackend(spec.steps),
    fromScenario: spec.steps === 'scenario',
    reload: spec.reload,
    timeoutSeconds: spec.timeout ?? scenario.wait.timeout,
  };
}

/** Each camera, the backend it films, and `auto`'s choice on each backend. */
const CAMERA_BACKEND: Record<Exclude<CameraSpec['name'], 'auto' | 'none'>, GuiBackendName> = {
  screencast: 'chrome',
  stepped: 'chrome',
  window: 'macos',
  snapshot: 'macos',
};
const AUTO_CAMERA: Record<GuiBackendName, CameraSpec['name']> = {
  chrome: 'screencast',
  macos: 'window',
};

/**
 * The camera a take films with on `backend`, `auto` resolved, or a `CliError` that says
 * how to fix a camera of the other backend or a window frame no camera can film.
 */
export function resolveCamera(backend: GuiBackendName, spec: CameraSpec): CameraSpec {
  const name = spec.name === 'auto' ? AUTO_CAMERA[backend] : spec.name;
  if (name !== 'none' && name !== 'auto') {
    const owner = CAMERA_BACKEND[name];
    if (owner !== backend) {
      const choices = CAMERA_NAMES.filter(
        (each) => each === 'auto' || each === 'none' || CAMERA_BACKEND[each] === backend,
      );
      throw new CliError(
        `camera ${name} films the ${owner} backend, not ${backend}; ` +
          `set video.camera.name to one of ${choices.join(', ')}`,
      );
    }
  }
  if (spec.frame && name !== 'window') {
    throw new CliError(
      'video.camera.frame films the macOS window title bar, which only the window camera ' +
        `can; ${name} cannot (use the macos backend's window camera, or drop the frame)`,
    );
  }
  return { ...spec, name };
}
