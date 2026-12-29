/**
 * The GUI commands that need no browser, in process: a dry run of `make` and `take` on a
 * GUI scenario, the refusals before anything starts, `settings` on a GUI scenario, and
 * `schema`, and `audit` on a finished take. `tests/golden/gui.tryscript.md` pins their
 * text; this file holds the exit codes and the JSON a caller reads.
 */

import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, vi } from 'vitest';
import { GUI_BACKENDS } from '../src/backends/camera.js';
import { guiBackend } from '../src/backends/registry.js';
import { runCli } from '../src/cli/program.js';
import type { AuditReport } from '../src/verify/audit.js';

const GOLDEN = join(import.meta.dirname, 'golden', 'gui');
const DEMO = join(GOLDEN, 'demo.md');
const BROKEN = join(GOLDEN, 'broken.md');

interface Run {
  code: number;
  stdout: string;
  stderr: string;
}

/** Run `vidtk <args>` in process, capturing its streams and exit code. */
async function vidtk(...args: string[]): Promise<Run> {
  let stdout = '';
  let stderr = '';
  const out = vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const err = vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.exitCode = undefined;
  try {
    await runCli(['node', 'vidtk', '--color=never', ...args]);
  } finally {
    out.mockRestore();
    err.mockRestore();
  }
  const code = exitCode();
  process.exitCode = undefined;
  return { code, stdout, stderr };
}

/** The exit code the run set, read outside the narrowing `process.exitCode = undefined` gives. */
function exitCode(): number {
  return Number(process.exitCode ?? 0);
}

describe('a dry run of a GUI scenario', () => {
  it('plans make: its deliveries, camera, and summary, with no problems', async () => {
    const run = await vidtk('--json', 'make', DEMO, '--gif', '--dry-run', '--out', 'made');
    assert.equal(run.code, 0, run.stderr);
    const plan = JSON.parse(run.stdout) as {
      deliveries: string[];
      backend: string;
      camera: string;
      summary: { steps: number; chapters: string[] };
      problems: string[];
    };
    assert.deepEqual(plan.deliveries, [join('made', 'demo.mp4'), join('made', 'demo.gif')]);
    assert.equal(plan.backend, 'chrome');
    assert.deepEqual(plan.summary.chapters, ['Pages', 'Search']);
    assert.deepEqual(plan.problems, []);
  });

  it('strips compound .vidtk.md suffix when naming deliveries', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'vidtk-suffix-'));
    try {
      const scenario = join(dir, 'tour.vidtk.md');
      copyFileSync(DEMO, scenario);
      copyFileSync(join(GOLDEN, 'targets.yaml'), join(dir, 'targets.yaml'));
      const run = await vidtk('--json', 'make', scenario, '--gif', '--dry-run', '--out', 'made');
      assert.equal(run.code, 0, run.stderr);
      const plan = JSON.parse(run.stdout) as { deliveries: string[]; problems: string[] };
      assert.deepEqual(plan.deliveries, [join('made', 'tour.mp4'), join('made', 'tour.gif')]);
      assert.deepEqual(plan.problems, []);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('follows the backend a flag sets, and the camera follows it', async () => {
    const run = await vidtk('make', DEMO, '--set', 'video.backend=macos', '--dry-run');
    assert.equal(run.code, 0, run.stderr);
    assert.match(run.stdout, /macos take, window camera: 6 steps/);
  });

  it('fails take with exit 1 when the file shows problems, listing each', async () => {
    const run = await vidtk('take', BROKEN, '--dry-run');
    assert.equal(run.code, 1);
    assert.equal((run.stdout.match(/^problem: /gm) ?? []).length, 4);
  });

  it('plans make --from against an existing GUI take and rejects invalid --from paths', async () => {
    const existingTake = join(GOLDEN, 'loading.take');
    const ok = await vidtk(
      '--json',
      'make',
      DEMO,
      '--from',
      existingTake,
      '--still',
      '--dry-run',
      '--out',
      'made',
    );
    assert.equal(ok.code, 0, ok.stderr);
    const plan = JSON.parse(ok.stdout) as { from: string; deliveries: string[] };
    assert.equal(plan.from, existingTake);
    assert.deepEqual(plan.deliveries, [join('made', 'demo.mp4'), join('made', 'demo.png')]);

    const missing = await vidtk('make', DEMO, '--from', join(GOLDEN, 'nope.take'), '--dry-run');
    assert.equal(missing.code, 2);
    assert.match(missing.stderr, /not a GUI take directory/);
  });

  it('resolves --settings on vidtk render for a GUI take', async () => {
    const existingTake = join(GOLDEN, 'loading.take');
    const run = await vidtk(
      '--json',
      'render',
      existingTake,
      '--settings',
      DEMO,
      '--set',
      'stage.style=studio',
      '--dry-run',
    );
    assert.equal(run.code, 0, run.stderr);
    const { settings } = JSON.parse(run.stdout) as {
      settings: { key: string; value: unknown; source: string }[];
    };
    assert.deepEqual(
      settings.find((s) => s.key === 'captions.min_seconds'),
      { key: 'captions.min_seconds', value: 2, source: 'file' },
    );
    assert.deepEqual(
      settings.find((s) => s.key === 'stage.style'),
      { key: 'stage.style', value: 'studio', source: 'flag' },
    );
  });

  it('refuses a camera of the other backend, saying which to use', async () => {
    const run = await vidtk('make', DEMO, '--set', 'video.camera.name=snapshot', '--dry-run');
    assert.equal(run.code, 2);
    assert.match(run.stderr, /set video\.camera\.name to one of/);
  });
});

describe('the backend registry', () => {
  it('films every GUI backend a scenario may name', () => {
    for (const name of GUI_BACKENDS) {
      assert.equal(guiBackend(name)?.name, name);
    }
  });
});

describe('settings and schema', () => {
  it('show a GUI scenario’s settings with their sources', async () => {
    const run = await vidtk('--json', 'settings', DEMO);
    assert.equal(run.code, 0, run.stderr);
    const { settings } = JSON.parse(run.stdout) as {
      settings: { key: string; value: unknown; source: string }[];
    };
    const width = settings.find((s) => s.key === 'window.width');
    assert.deepEqual(width, { key: 'window.width', value: 1000, source: 'file' });
  });

  it('print the scenario schema and the target map schema as JSON', async () => {
    const scenario = await vidtk('schema');
    const targets = await vidtk('schema', '--targets');
    assert.equal(scenario.code, 0);
    assert.equal(targets.code, 0);
    const parsed = JSON.parse(scenario.stdout) as { anyOf: unknown[] };
    assert.equal(parsed.anyOf.length, 2);
    assert.equal(
      typeof (JSON.parse(targets.stdout) as { properties: object }).properties,
      'object',
    );
  });
});

describe('audit', () => {
  const TAKE = join(GOLDEN, 'loading.take');

  it('reports each step’s busy states and reads, with the take’s ignore list or a flag’s', async () => {
    const kept = await vidtk('--json', 'audit', TAKE);
    const all = await vidtk('--json', 'audit', TAKE, '--set', 'audit.ignore=[]');
    assert.equal(kept.code, 0, kept.stderr);
    const ignoring = JSON.parse(kept.stdout) as AuditReport;
    const counting = JSON.parse(all.stdout) as AuditReport;
    assert.equal(ignoring.kind, 'vidtk.gui-audit');
    assert.deepEqual(ignoring.totals, { busy_steps: 2, reads: 4, again: 2 });
    assert.deepEqual(counting.totals, { busy_steps: 2, reads: 5, again: 2 });
    const text = await vidtk('audit', TAKE);
    assert.match(text.stdout, /^repeated over the take:$/m);
  });

  it('refuses a scenario, which is not a take', async () => {
    const run = await vidtk('audit', DEMO);
    assert.equal(run.code, 2);
    assert.match(run.stderr, /demo\.md is not a GUI take directory/);
  });
});
