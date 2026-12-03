import assert from 'node:assert/strict';
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { program } from '../src/cli/program.js';
import { VERSION } from '../src/core/package.js';
import { bundleFiles, installSkill, ownerLine, SKILL_ROOTS } from '../src/core/skill.js';
import { parseScenario } from '../src/scenario/terminal.js';

const project = (): string => mkdtempSync(join(tmpdir(), 'vidtk-skill-'));
const snapshot = (root: string): string[] =>
  SKILL_ROOTS.flatMap((r) =>
    readdirSync(join(root, r), { recursive: true }).map((f) => `${r}/${String(f)}`),
  )
    .filter((f) => statSync(join(root, f)).isFile())
    .sort();

describe('skill bundle', () => {
  it('pins the zero-install fallback to this package’s own version', () => {
    const skill = bundleFiles().get('SKILL.md')!;
    const pins = [...skill.matchAll(/vidtk-cli@([\w.-]+)/g)].map((m) => m[1]);
    assert.ok(pins.length > 0, 'the skill names a pinned fallback');
    assert.deepEqual([...new Set(pins)], [VERSION]);
    assert.ok(!skill.includes('Bash(npx'), 'the skill pre-approves no package runner');
  });

  it('names only commands and options this vidtk has, and a scenario it reads', () => {
    const skill = bundleFiles().get('SKILL.md')!;
    const cli = program();
    const commands = new Map(cli.commands.map((c) => [c.name(), c]));
    const named = [...skill.matchAll(/`vidtk (?:<command>|([a-z]+))([^`]*)`/g)];
    assert.ok(named.length > 0);
    for (const [whole, name, rest] of named) {
      if (name === undefined) {
        continue;
      }
      const command = commands.get(name);
      assert.ok(command !== undefined, `the skill names ${whole}, not a command`);
      for (const [flag] of (rest ?? '').matchAll(/--[\w-]+/g)) {
        const known = [...command.options, ...cli.options].some((o) => o.long === flag);
        assert.ok(known || flag === '--help', `${whole}: ${flag} is not an option`);
      }
    }
    const example = /```yaml\n([\s\S]*?)```/.exec(skill)![1]!.replace(/^ {3}/gm, '');
    assert.doesNotThrow(() => parseScenario(example, 'demo.yaml'));
  });
});

describe('skill install', () => {
  it('installs both agent locations with an ownership line, and a second install changes nothing', () => {
    const root = project();
    const first = installSkill({ scope: 'project', root });
    assert.deepEqual(
      first.targets.map((t) => t.action),
      ['created', 'created'],
    );
    for (const r of SKILL_ROOTS) {
      assert.ok(readFileSync(join(root, r, 'vidtk', 'SKILL.md'), 'utf8').includes(ownerLine()));
    }
    const read = (): string[] =>
      snapshot(root).map((f) => `${f}\n${readFileSync(join(root, f), 'utf8')}`);
    const before = read();
    const second = installSkill({ scope: 'project', root });
    assert.deepEqual(
      second.targets.map((t) => t.action),
      ['unchanged', 'unchanged'],
    );
    assert.deepEqual(read(), before);
  });

  it('writes nothing on a dry run', () => {
    const root = project();
    const result = installSkill({ scope: 'project', root, dryRun: true });
    assert.deepEqual(
      result.targets.map((t) => t.action),
      ['would create', 'would create'],
    );
    assert.deepEqual(readdirSync(root), []);
  });

  it('replaces a bundle an older vidtk wrote, and removes files the new bundle lacks', () => {
    const root = project();
    const dir = join(root, '.claude/skills/vidtk');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'SKILL.md'), `---\nname: vidtk\n---\n${ownerLine('0.0.1')}\nold\n`);
    writeFileSync(join(dir, 'stale.md'), 'stale');
    const result = installSkill({ scope: 'project', root });
    assert.equal(result.targets[1]!.action, 'updated');
    assert.deepEqual(readdirSync(dir), ['SKILL.md']);
  });

  it('refuses a bundle the user wrote, or a newer vidtk wrote, and writes nothing anywhere', () => {
    for (const content of [
      '---\nname: vidtk\n---\nmine\n',
      `---\nname: vidtk\n---\n${ownerLine('999.0.0')}\n`,
    ]) {
      const root = project();
      const dir = join(root, '.claude/skills/vidtk');
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, 'SKILL.md'), content);
      assert.throws(
        () => installSkill({ scope: 'project', root }),
        /not installed by vidtk|newer than this vidtk/,
      );
      assert.equal(readFileSync(join(dir, 'SKILL.md'), 'utf8'), content);
      assert.ok(!readdirSync(root).includes('.agents'), 'the other target was not written either');
    }
  });

  it('refuses to install through a symbolic link', () => {
    const root = project();
    const elsewhere = project();
    symlinkSync(elsewhere, join(root, '.agents'));
    assert.throws(() => installSkill({ scope: 'project', root }), /symbolic link/);
    assert.deepEqual(readdirSync(elsewhere), []);
  });
});
