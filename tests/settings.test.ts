import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  DEFAULTS,
  getPath,
  parseBytes,
  parseOverride,
  resolveSettings,
  settingKeys,
} from '../src/core/settings.js';
import { flagOverrides } from '../src/cli/lib/settings.js';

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

  it('lets a later --set win over a named flag', () => {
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
});
