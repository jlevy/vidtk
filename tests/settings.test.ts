import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parse as parseYaml } from 'yaml';
import { describe, it } from 'vitest';
import {
  DEFAULTS,
  getPath,
  parseBytes,
  parseOverride,
  resolveSettings,
  settingKeys,
} from '../src/core/settings.js';
import { flagOverrides, knownKeys, readSettingsFile } from '../src/cli/lib/settings.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { renderSettingFor } from '../src/render/capture.js';

describe('settings', () => {
  it('resolves every key to its default with nothing set', () => {
    const { settings, sources } = resolveSettings({});
    assert.deepEqual(
      sources.map((s) => s.key),
      settingKeys(),
    );
    for (const { key, value, source } of sources) {
      assert.equal(source, 'default', key);
      assert.deepEqual(value, getPath(DEFAULTS, key), key);
      assert.deepEqual(getPath(settings, key), value, key);
    }
  });

  it('ranks a flag over the file over the default', () => {
    const raw = { video: { fps: 30, gif: { fps: 20 } } };
    const { settings, sources } = resolveSettings(raw, [{ key: 'video.fps', value: 24 }]);
    const at = (key: string) => sources.find((s) => s.key === key);
    assert.equal(settings.video.fps, 24);
    assert.equal(at('video.fps')?.source, 'flag');
    assert.equal(at('video.gif.fps')?.source, 'file');
    assert.equal(at('video.gif.fps')?.value, 20);
    assert.equal(at('video.webp.fps')?.source, 'default');
  });

  it('lets --set win over a named flag for the same path', () => {
    const overrides = flagOverrides({ set: ['video.fps=50'], fps: 30, maxBytes: '2MB' });
    const { settings } = resolveSettings({}, overrides);
    assert.equal(settings.video.fps, 50);
    for (const profile of ['web', 'gif', 'webp'] as const) {
      assert.equal(settings.video[profile].max_bytes, 2e6);
    }
  });

  it('reads a scenario file as settings, ignoring what the take runs', () => {
    const { settings } = resolveSettings({ title: 'x', steps: [{ run: 'ls' }], tail: 1 });
    assert.equal(settings.tail, 1);
  });

  it('parses override values as YAML and refuses unknown keys by name', () => {
    assert.deepEqual(parseOverride('video.web.crf=18'), { key: 'video.web.crf', value: 18 });
    assert.deepEqual(parseOverride('video.webp.lossless=true'), {
      key: 'video.webp.lossless',
      value: true,
    });
    assert.throws(
      () => parseOverride('video.crf=18'),
      /unknown setting "video.crf".*video\.web\.crf/,
    );
    assert.throws(() => parseOverride('video.fps'), /<path>=<value>/);
  });

  it('names the bad setting and why', () => {
    assert.throws(
      () => resolveSettings({ video: { web: { preset: 'fastest' } } }, [], 'demo.yaml'),
      /demo\.yaml: invalid settings\n {2}video\.web\.preset:/,
    );
    assert.throws(() => resolveSettings({ video: { bogus: 1 } }), /video/);
  });

  it('reads sizes in decimal and binary units', () => {
    assert.equal(parseBytes('5MB'), 5e6);
    assert.equal(parseBytes('800 kb'), 8e5);
    assert.equal(parseBytes('2MiB'), 2 * 1024 * 1024);
    assert.equal(parseBytes(1234), 1234);
    assert.throws(() => parseBytes('5 parsecs'), /5MB/);
    assert.equal(
      resolveSettings({ video: { gif: { max_bytes: '1.5MB' } } }).settings.video.gif.max_bytes,
      1.5e6,
    );
  });
  it('reads an H.264 level written as a YAML number, in a file and from --set', () => {
    const fromFile = resolveSettings(parseYaml('video: { web: { level: 4.0 } }'));
    assert.equal(fromFile.settings.video.web.level, '4.0');
    const fromFlag = resolveSettings({}, [parseOverride('video.web.level=4.1')]);
    assert.equal(fromFlag.settings.video.web.level, '4.1');
    assert.throws(() => resolveSettings({}, [parseOverride('video.web.level=4.3')]), /level/);
  });

  it('takes a --set value YAML would read a comment in as the text given', () => {
    const foreground = parseOverride('terminal.theme.foreground=#ffffff');
    assert.equal(foreground.value, '#ffffff');
    assert.equal(resolveSettings({}, [foreground]).settings.terminal.theme.foreground, '#ffffff');
    assert.equal(parseOverride('terminal.font_family=Fira Code #2').value, 'Fira Code #2');
    assert.equal(parseOverride('terminal.font_family="Fira Code #2"').value, 'Fira Code #2');
    assert.equal(parseOverride('video.web.scale=null').value, null);
  });

  it('refuses a settings file with a key that is neither a setting nor a scenario field', () => {
    assert.throws(
      () => knownKeys({ vidoe: { fps: 30 } }, 's.yaml'),
      /s\.yaml: unknown key "vidoe"/,
    );
    assert.throws(() => knownKeys(['video'], 's.yaml'), /must be a mapping/);
    assert.deepEqual(knownKeys(null, 's.yaml'), {});
    const scenario: unknown = parseYaml(
      readFileSync(join(PACKAGE_ROOT, 'examples/terminal/hello.yaml'), 'utf8'),
    );
    assert.equal(knownKeys(scenario, 'hello.yaml'), scenario);
  });

  it('takes any backend’s scenario as a settings file, front matter and all', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vidtk-settings-'));
    try {
      const file = join(dir, 'tour.md');
      writeFileSync(
        file,
        [
          '---',
          'url: http://127.0.0.1:8123/',
          'video: { backend: chrome, fps: 30 }',
          'server: { run: "npm start", ready: "http://127.0.0.1:8123/" }',
          'targets: { targets: { save: "#save" } }',
          'steps: [{ click: save }]',
          '---',
          '',
          'The tour, in prose the loader never reads.',
        ].join('\n'),
      );
      const raw = readSettingsFile(file) as { video: { fps: number } };
      assert.equal(raw.video.fps, 30);
      writeFileSync(file, '---\nurl: x\ntargts: {}\n---\n');
      assert.throws(() => readSettingsFile(file), /tour\.md: unknown key "targts"/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('refuses a size budget of zero, and reads --max-bytes null as none', () => {
    assert.throws(() => resolveSettings({ video: { gif: { max_bytes: '0MB' } } }), /above 0/);
    const { settings } = resolveSettings({}, flagOverrides({ set: [], maxBytes: 'null' }));
    assert.equal(settings.video.gif.max_bytes, null);
  });

  it('refuses rates and scales too small for ffmpeg to encode', () => {
    for (const [key, value] of [
      ['video.web.fps', 0.05],
      ['video.web.scale', 0.001],
      ['video.webm.fps', 0.05],
      ['video.webm.scale', 0.001],
      ['video.gif.fps', 0.001],
      ['video.scale', 1.5],
    ] as const) {
      assert.throws(() => resolveSettings({}, [{ key, value }]), new RegExp(key), key);
    }
  });

  it('records in a derived delivery’s receipt only the settings that shaped it', () => {
    // The channel chose its knobs; the master fixed the rest.
    for (const profile of ['web', 'gif', 'webp', 'webm', 'still'] as const) {
      const recorded = settingKeys().filter((key) => renderSettingFor(profile, key, true));
      assert.deepEqual(
        recorded.filter(
          (key) =>
            key !== 'channel' && key !== 'video.scale' && !key.startsWith(`video.${profile}.`),
        ),
        [],
        profile,
      );
      assert.ok(recorded.includes('video.scale'), profile);
      assert.ok(renderSettingFor(profile, 'video.fps', false), 'a capture records its rate');
    }
  });
});
