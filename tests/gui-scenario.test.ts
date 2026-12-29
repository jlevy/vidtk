/**
 * GUI scenarios (src/scenario/gui.ts) and what the file alone says about them
 * (src/core/check.ts): a valid scenario loads, and an author's mistakes are refused with a
 * message that names the field, before anything is filmed. Ported from gui-demo's
 * `tests/scenario.test.mjs`, less its SoftSchema envelope, output and still fields, and
 * camera-name grammar, which vidtk replaced with settings.
 */

import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, it } from 'vitest';
import { checkScenario, needed, summarize } from '../src/core/check.js';
import { CliError } from '../src/core/errors.js';
import type { Override } from '../src/core/settings.js';
import { DEFAULTS } from '../src/core/settings.js';
import {
  type GuiScenario,
  guiStepHold,
  parseReference,
  resolveCamera,
  resolveWarmup,
  stepsFor,
} from '../src/scenario/gui.js';
import { loadAnyScenario } from '../src/scenario/load.js';

const root = mkdtempSync(join(tmpdir(), 'vidtk-gui-scenario-'));
afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

const MAP = `
opened: [ready]
targets:
  tree.row: "[data-row='$1']"
  palette.dialog: "#palette"
  pair: { selector: "[data-a='$1'][data-b='$2']" }
waits:
  ready: { present: ["#app"] }
  tree.open: { present: ["[data-open='$1']"] }
regions: { tree: "#tree" }
busy: [".spinner"]
`;

/** A Markdown scenario: the front matter is the scenario, the body is prose. */
function scenarioText(steps: string, header = ''): string {
  return `---
title: "A demo"
url: $CORPUS/docs
targets: targets.yaml
video: { backend: chrome }
pointer: { seed: 1 }
typing: { seed: 2 }
${header}
steps:
${steps}
---

Prose the loader never reads: title: [unclosed
`;
}

let counter = 0;
function load(
  text: string,
  options: { map?: string; env?: NodeJS.ProcessEnv; name?: string; overrides?: Override[] } = {},
): GuiScenario {
  const { map = MAP, env = { CORPUS: '/corpus' }, name = 'scenario.md', overrides = [] } = options;
  const dir = mkdtempSync(join(root, `case${String(counter++)}-`));
  writeFileSync(join(dir, 'targets.yaml'), map);
  const file = join(dir, name);
  writeFileSync(file, text);
  const loaded = loadAnyScenario(file, env, overrides);
  assert.notEqual(loaded.backend, 'terminal');
  return loaded.scenario as GuiScenario;
}

describe('loading a GUI scenario', () => {
  it('loads a valid scenario and expands $VARIABLES', () => {
    const scenario = load(
      scenarioText(`
  - chapter: Files
    caption: hello
    hold: 1
  - click: tree.row(docs)
    wait: tree.open(docs)
  - zoom: { to: palette.dialog, scale: 1.5 }
`),
    );
    assert.equal(scenario.resolvedUrl, '/corpus/docs');
    assert.equal(scenario.steps.length, 3);
    assert.equal(scenario.map.targets['palette.dialog'], '#palette');
    assert.equal(scenario.video.backend, 'chrome');
  });

  it('reads a YAML scenario and an inline target map the same way', () => {
    const yaml = `title: inline
url: http://localhost:1/
video: { backend: macos }
targets:
  targets: { button: "#go" }
  waits: { done: { present: ["#done"] } }
steps:
  - click: button
    wait: done
`;
    const scenario = load(yaml, { name: 'inline.yaml' });
    assert.equal(scenario.video.backend, 'macos');
    assert.equal(scenario.map.targets.button, '#go');
    assert.equal(scenario.mapFile, scenario.file);
  });

  it('refuses an unset $VARIABLE rather than leaving it empty', () => {
    assert.throws(() => load(scenarioText('  - hold: 1'), { env: {} }), /CORPUS is not set/);
  });

  it('refuses an unknown verb, naming the field', () => {
    assert.throws(() => load(scenarioText('  - jump: tree.row')), /steps\.0.*jump/s);
  });

  it('refuses a step with two input verbs', () => {
    assert.throws(
      () => load(scenarioText('  - click: tree.row\n    hover: tree.row')),
      /at most one of/,
    );
  });

  it('refuses an unknown backend before reading the steps', () => {
    const text = scenarioText('  - hold: 1').replace('backend: chrome', 'backend: firefox');
    assert.throws(() => load(text), /video\.backend is "firefox"/);
  });

  it('refuses a GUI scenario with no page to open', () => {
    const text = scenarioText('  - hold: 1').replace('url: $CORPUS/docs\n', '');
    assert.throws(() => load(text), /url/);
  });

  it('refuses an empty step list', () => {
    assert.throws(() => load(scenarioText('  []')), /steps/);
  });

  it('refuses an unknown target, naming the step, field, and name', () => {
    assert.throws(
      () => load(scenarioText('  - hold: 1\n  - click: nowhere.row(x)')),
      /steps\.1\.click: no target "nowhere\.row\(x\)"/,
    );
  });

  it('refuses an unknown target in a scroll or a zoom', () => {
    assert.throws(
      () => load(scenarioText('  - scroll: { over: nowhere, by: 100 }')),
      /steps\.0\.scroll\.over/,
    );
    assert.throws(
      () => load(scenarioText('  - zoom: { to: nowhere, scale: 2 }')),
      /steps\.0\.zoom\.to/,
    );
  });

  it('refuses an unknown wait, and knows the built-in ones', () => {
    assert.throws(
      () => load(scenarioText('  - click: tree.row(a)\n    wait: gone')),
      /steps\.0\.wait: no wait "gone"/,
    );
    assert.equal(load(scenarioText('  - click: tree.row(a)\n    wait: settled')).steps.length, 1);
  });

  it('refuses a name every object inherits, which no map defines', () => {
    for (const name of ['constructor', 'toString', '__proto__']) {
      assert.throws(
        () => load(scenarioText(`  - click: ${name}`)),
        new RegExp(`steps\\.0\\.click: no target "${name}"`),
      );
      assert.throws(
        () => load(scenarioText(`  - click: tree.row(a)\n    wait: ${name}`)),
        new RegExp(`steps\\.0\\.wait: no wait "${name}"`),
      );
    }
  });

  it('refuses a reference that is no name, saying where it is', () => {
    assert.throws(
      () => load(scenarioText('  - hold: 1\n  - click: "tree row(x"')),
      /steps\.1\.click: "tree row\(x" is not a name or name\(argument\)/,
    );
  });

  it('refuses a target map whose opened wait is not defined', () => {
    const map = MAP.replace('opened: [ready]', 'opened: [missing]');
    assert.throws(() => load(scenarioText('  - hold: 1'), { map }), /opened: no wait "missing"/);
  });

  it('refuses a target map that is not one', () => {
    assert.throws(
      () => load(scenarioText('  - hold: 1'), { map: 'targets: [1]\n' }),
      /invalid target map/,
    );
  });

  it('refuses a zoom scale outside the supported range', () => {
    assert.throws(
      () => load(scenarioText('  - zoom: { to: palette.dialog, scale: 40 }')),
      /steps\.0\.zoom/,
    );
  });

  it('refuses front matter that is not YAML, naming the file', () => {
    assert.throws(() => load('---\ntitle: [unclosed\n---\n'), /scenario\.md: not valid YAML/);
  });

  it('refuses a Markdown file with no front matter', () => {
    assert.throws(() => load('# Just prose\n'), /starts with a --- line/);
  });

  it('applies an override before choosing the backend', () => {
    const scenario = load(scenarioText('  - hold: 1'), {
      overrides: [{ key: 'video.backend', value: 'macos' }],
    });
    assert.equal(scenario.video.backend, 'macos');
    assert.equal(scenario.sources.find((s) => s.key === 'video.backend')?.source, 'flag');
  });

  it('loads callout shorthands, structured title cards, dismissals, and badge placement settings', () => {
    const scenario = load(
      scenarioText(
        `
  - callout:
      eyebrow: TOUR
      wordmark: SampleApp
      title: Intro card
      body: Clean background title
      surface: backdrop
      position: center
      size: large
      fade_in: 0
    hold: 1.5
  - key: t
    callout: "Visual Treemap"
    hold: 2
  - callout: { title: Persistent note, surface: glass, position: lower-center, persist: true }
    hold: 1
  - callout: out
    hold: 0.5
`,
        'stage: { style: studio, badges_position: bottom-center, badges_size: xlarge, badges_radius: 0, callout_surface: glass, callout_size: large, callout_radius: 0 }',
      ),
    );
    assert.equal(scenario.stage.badges_position, 'bottom-center');
    assert.equal(scenario.stage.badges_size, 'xlarge');
    assert.equal(scenario.stage.badges_radius, 0);
    assert.equal(scenario.stage.callout_size, 'large');
    assert.equal(scenario.stage.callout_radius, 0);
    assert.equal(scenario.steps.length, 4);
    assert.deepEqual(checkScenario(scenario, 'chrome'), []);
    assert.equal(summarize(scenario, 'chrome').callouts, 3);
  });

  it('refuses invalid callout combinations and stray callout dismissals', () => {
    assert.throws(
      () => load(scenarioText('  - callout: { eyebrow: ONLY_KICKER }')),
      /at least `wordmark`, `title`, or `body`/,
    );
    const wordmarkOnly = load(scenarioText('  - callout: { wordmark: BrandName }'));
    assert.deepEqual(checkScenario(wordmarkOnly, 'chrome'), []);
    assert.throws(
      () => load(scenarioText('  - callout: { title: Both, persist: true, seconds: 2 }')),
      /cannot set both `persist: true` and `seconds`/,
    );
    const stray = load(scenarioText('  - callout: out\n  - callout: "   "'));
    const problems = checkScenario(stray, 'chrome').map((p) => p.replace(/^.* step/, 'step'));
    assert.deepEqual(problems, [
      'step 1 callout: out with no earlier callout',
      'step 2 callout: is empty',
    ]);
  });

  it('validates callout.image and stage.title_bar_mark paths and extensions', () => {
    const assetDir = mkdtempSync(join(root, 'assets-'));
    const logo = join(assetDir, 'logo.png');
    const mark = join(assetDir, 'mark.svg');
    const fakeDir = join(assetDir, 'dir.png');
    const notes = join(assetDir, 'notes.txt');
    writeFileSync(logo, Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    writeFileSync(mark, '<svg xmlns="http://www.w3.org/2000/svg"/>');
    mkdirSync(fakeDir);
    writeFileSync(notes, 'plain text');

    // Relative and absolute image paths both resolve cleanly.
    const valid = load(
      scenarioText(
        `  - callout: { wordmark: SampleApp, image: ${JSON.stringify(logo)} }\n    hold: 1`,
        `stage: { style: studio, title_bar_mark: ${JSON.stringify(mark)} }`,
      ),
    );
    assert.deepEqual(checkScenario(valid, 'chrome'), []);

    // Missing file, directory path, and unsupported extension are all reported.
    const invalid = load(
      scenarioText(
        `  - callout: { title: Missing, image: ./missing.png }\n` +
          `  - callout: { title: Dir, image: ${JSON.stringify(fakeDir)} }\n` +
          `  - callout: { title: BadExt, image: ${JSON.stringify(notes)} }`,
        'stage: { title_bar_mark: ./no-such-mark.svg }',
      ),
    );
    const problems = checkScenario(invalid, 'chrome');
    assert.equal(problems.length, 4, problems.join('\n'));
    assert.match(problems[0]!, /stage\.title_bar_mark: image file not found/);
    assert.match(problems[1]!, /step 1 callout\.image: image file not found/);
    assert.match(problems[2]!, /step 2 callout\.image: image path is not a regular file/);
    assert.match(problems[3]!, /step 3 callout\.image: unsupported image extension "\.txt"/);
  });

  it('allows an exact hygiene string only with a reason', () => {
    const ok = load(
      scenarioText(
        '  - hold: 1',
        'hygiene: { allow: [{ text: "{ name: Ada }", reason: "the corpus\'s public authorship" }] }',
      ),
    );
    assert.deepEqual(ok.hygiene.allow, [
      { text: '{ name: Ada }', reason: "the corpus's public authorship" },
    ]);
    for (const hygiene of [
      'hygiene: { allow: [{ text: "Ada" }] }',
      'hygiene: { allow: [{ text: "Ada", reason: "" }] }',
      'hygiene: { allow: [{ text: "", reason: "why" }] }',
      'hygiene: { allow: ["Ada"] }',
    ]) {
      assert.throws(() => load(scenarioText('  - hold: 1', hygiene)), /hygiene\.allow/, hygiene);
    }
  });
});

describe('parseReference', () => {
  it('splits a name from its arguments', () => {
    assert.deepEqual(parseReference('tree.row(docs/a.md, b)'), {
      name: 'tree.row',
      args: ['docs/a.md', 'b'],
    });
    assert.deepEqual(parseReference('palette.open'), { name: 'palette.open', args: [] });
  });

  it('refuses text that is neither', () => {
    assert.throws(() => parseReference('tree row'), /not a name/);
  });
});

describe('stepsFor and guiStepHold', () => {
  it('keeps steps with no `only` and those naming the backend', () => {
    const scenario = load(
      scenarioText(`
  - hold: 1
  - hold: 2
    only: macos
  - hold: 3
    only: chrome
`),
    );
    assert.deepEqual(
      stepsFor(scenario, 'chrome').map((step) => step.hold),
      [1, 3],
    );
    assert.deepEqual(
      stepsFor(scenario, 'macos').map((step) => step.hold),
      [1, 2],
    );
  });

  it("holds a step for its own hold, else the scenario's", () => {
    const scenario = load(scenarioText('  - hold: 0.25\n  - caption: hi', 'hold: 0.75'));
    assert.deepEqual(
      scenario.steps.map((step) => guiStepHold(scenario, step)),
      [0.25, 0.75],
    );
  });
});

describe('resolveCamera', () => {
  const camera = DEFAULTS.video.camera;

  it("resolves auto to each backend's own camera", () => {
    assert.equal(resolveCamera('chrome', camera).name, 'screencast');
    assert.equal(resolveCamera('macos', camera).name, 'window');
  });

  it('refuses a camera that films the other backend, saying how to fix it', () => {
    assert.throws(
      () => resolveCamera('chrome', { ...camera, name: 'snapshot' }),
      (error: unknown) =>
        error instanceof CliError &&
        error.message.includes('films the macos backend, not chrome') &&
        error.message.includes('auto, none, screencast, stepped'),
    );
  });

  it('refuses a window frame on any camera but the macOS window camera', () => {
    assert.throws(() => resolveCamera('chrome', { ...camera, frame: true }), /title bar/);
    assert.throws(
      () => resolveCamera('macos', { ...camera, name: 'snapshot', frame: true }),
      /title bar/,
    );
    assert.equal(resolveCamera('macos', { ...camera, frame: true }).frame, true);
  });

  it('lets none film nothing on either backend', () => {
    assert.equal(resolveCamera('chrome', { ...camera, name: 'none' }).name, 'none');
    assert.equal(resolveCamera('macos', { ...camera, name: 'none' }).name, 'none');
  });
});

describe('checkScenario', () => {
  it('finds nothing wrong with a sound scenario', () => {
    const scenario = load(
      scenarioText(`
  - click: tree.row(docs)
    wait: tree.open(docs)
  - key: Enter
  - type: "Hello, world!"
  - zoom: { to: palette.dialog }
  - zoom: out
`),
    );
    assert.deepEqual(checkScenario(scenario, 'chrome'), []);
  });

  it('finds a reference with too few arguments for its $N', () => {
    const scenario = load(scenarioText('  - click: pair(one)\n  - click: tree.row'));
    assert.deepEqual(
      checkScenario(scenario, 'chrome').map((problem) => problem.replace(/^.* step/, 'step')),
      [
        'step 1 click: pair needs 2 argument(s), got 1',
        'step 2 click: tree.row needs 1 argument(s), got 0',
      ],
    );
  });

  it('finds keys and characters the driver cannot press, empty text, and a stray zoom out', () => {
    const scenario = load(
      scenarioText(`
  - key: Hyper
  - type: "naïve"
  - caption: "  "
  - zoom: out
`),
    );
    const problems = checkScenario(scenario, 'chrome').map((p) => p.replace(/^.* step/, 'step'));
    assert.equal(problems.length, 4, problems.join('\n'));
    assert.match(problems[0]!, /^step 1 key: "Hyper" is not a key/);
    assert.match(problems[1]!, /^step 2 type: no key types "ï"/);
    assert.equal(problems[2], 'step 3 caption: is empty');
    assert.equal(problems[3], 'step 4 zoom: out with no earlier zoom in');
  });

  it("checks only the backend's own steps, numbered as the file has them", () => {
    const scenario = load(
      scenarioText('  - hold: 1\n    only: chrome\n  - key: Hyper\n    only: macos'),
    );
    assert.deepEqual(checkScenario(scenario, 'chrome'), []);
    const problems = checkScenario(scenario, 'macos').map((p) => p.replace(/^.* step/, 'step'));
    assert.equal(problems.length, 1);
    assert.match(problems[0]!, /^step 2 key:/);
  });

  it('finds a scenario with no step for the backend', () => {
    const scenario = load(scenarioText('  - hold: 1\n    only: macos'));
    assert.deepEqual(
      checkScenario(scenario, 'chrome').map((p) => p.replace(/^.*: no step/, 'no step')),
      ['no step runs on chrome; each is `only` another backend'],
    );
  });

  it('finds a zoom in while zoomed in, which the stage cannot ease between', () => {
    const scenario = load(
      scenarioText(`
  - zoom: { to: palette.dialog }
  - zoom: { to: tree.row(docs) }
  - zoom: out
  - zoom: { to: palette.dialog }
`),
    );
    assert.deepEqual(
      checkScenario(scenario, 'chrome').map((p) => p.replace(/^.* step/, 'step')),
      ['step 2 zoom: in while zoomed in; zoom out first'],
    );
  });

  it('counts every $N the page helper fills, in any string of a target or wait', () => {
    assert.equal(needed({ role: 'button', name: 'Save', within: "[data-panel='$1']" }), 1);
    assert.equal(needed({ selector: '.row', under: "[data-layer='$2']" }), 2);
    assert.equal(needed('[data-cell="$10"]'), 10);
    assert.equal(needed({ present: ['#app'] }), 0);
  });
});

describe('summarize', () => {
  it('counts the steps, chapters, captions, and zooms, and floors the length', () => {
    const scenario = load(
      scenarioText(
        `
  - chapter: One
    caption: first
    hold: 1
  - chapter: Two
    zoom: { to: palette.dialog }
    hold: 2
  - type: abc
    hold: 0
`,
        'lead_in: 0.5\ntail: 1',
      ),
    );
    const summary = summarize(scenario, 'chrome');
    assert.equal(summary.steps, 3);
    assert.deepEqual(summary.chapters, ['One', 'Two']);
    assert.equal(summary.captions, 1);
    assert.equal(summary.zooms, 1);
    // 0.5 lead-in + 1 + 2 + 0 holds + 1 tail, plus three keys at the mean pace.
    assert.ok(summary.min_seconds > 4.5 && summary.min_seconds < 5, String(summary.min_seconds));
    assert.equal(summary.warmup_steps, undefined);
  });

  it('parses, validates, and summarizes warmup in boolean, array, and object forms', () => {
    const boolWarmup = load(
      scenarioText(
        `
  - callout: Intro
    hold: 1
  - click: tree.row(docs)
    wait: tree.open(docs)
`,
        'warmup: true',
      ),
    );
    const resolvedBool = resolveWarmup(boolWarmup, 'chrome');
    assert.ok(resolvedBool !== null);
    assert.equal(resolvedBool.fromScenario, true);
    assert.equal(resolvedBool.reload, true);
    assert.equal(resolvedBool.steps.length, 1);
    assert.equal(summarize(boolWarmup, 'chrome').warmup_steps, 1);

    const listWarmup = load(
      scenarioText(
        '  - click: tree.row(docs)',
        `warmup:
  - click: tree.row(docs)
    wait: tree.open(docs)`,
      ),
    );
    const resolvedList = resolveWarmup(listWarmup, 'chrome');
    assert.ok(resolvedList !== null);
    assert.equal(resolvedList.fromScenario, false);
    assert.equal(resolvedList.reload, true);
    assert.equal(resolvedList.steps.length, 1);
    assert.equal(summarize(listWarmup, 'chrome').warmup_steps, 1);

    const objWarmup = load(
      scenarioText(
        '  - click: tree.row(docs)',
        `warmup:
  steps: scenario
  reload: false
  timeout: 45`,
      ),
    );
    const resolvedObj = resolveWarmup(objWarmup, 'chrome');
    assert.ok(resolvedObj !== null);
    assert.equal(resolvedObj.reload, false);
    assert.equal(resolvedObj.timeoutSeconds, 45);

    assert.throws(
      () => load(scenarioText('  - hold: 1', 'warmup:\n  - click: missing.row(a)')),
      /warmup\.0\.click: no target "missing\.row\(a\)"/,
    );
    const badKey = load(scenarioText('  - hold: 1', 'warmup:\n  - key: Hyper'));
    assert.match(checkScenario(badKey, 'chrome')[0] ?? '', /warmup step 1 key:/);
  });
});
