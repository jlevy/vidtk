/**
 * Channel profiles: what each one resolves to, where each value is said to come from,
 * and that every profile has a guide that takes its values from the code.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { CHANNEL_NAMES, channelEntries, CHANNELS } from '../src/core/channels.js';
import { GUIDE_DIR, guideTopics, renderGuide, show } from '../src/core/guide.js';
import { DELIVERY_NAMES } from '../src/core/profiles.js';
import { getPath, resolveSettings, settingKeys } from '../src/core/settings.js';
import { flagOverrides } from '../src/cli/lib/settings.js';
import { parseScenario } from '../src/scenario/terminal.js';
import { formatAspect, limitWarnings, sizeWarnings } from '../src/verify/limits.js';

const sourceOf = (sources: { key: string; source: string }[], key: string): string | undefined =>
  sources.find((s) => s.key === key)?.source;

describe('channel profiles', () => {
  it('each resolves to exactly its own values, each sourced to the channel', () => {
    const keys = new Set(settingKeys());
    for (const name of CHANNEL_NAMES) {
      const { settings, sources } = resolveSettings({ channel: name });
      const entries = channelEntries(name);
      assert.ok(entries.length > 0, name);
      for (const [key, { value, why }] of entries) {
        assert.ok(keys.has(key), `${name}: ${key} is a setting`);
        assert.ok(why.trim().length > 0, `${name}: ${key} says why`);
        assert.deepEqual(getPath(settings, key), value, `${name}: ${key}`);
        assert.equal(sourceOf(sources, key), `channel:${name}`, `${name}: ${key}`);
      }
      const own = new Set(entries.map(([key]) => key));
      for (const { key, source } of sources) {
        if (!own.has(key)) {
          assert.equal(source, key === 'channel' ? 'file' : 'default', `${name}: ${key}`);
        }
      }
    }
  });

  it('names only deliveries vidtk makes, each once', () => {
    for (const name of CHANNEL_NAMES) {
      const deliveries = CHANNELS[name].values.deliveries.value;
      assert.ok(deliveries.every((d) => (DELIVERY_NAMES as readonly string[]).includes(d)));
      assert.equal(new Set(deliveries).size, deliveries.length, name);
    }
  });

  it('ranks a flag over the file over the channel over the default', () => {
    const raw = { channel: 'x', video: { web: { fps: 25 } }, limits: { aspect: null } };
    const { settings, sources } = resolveSettings(raw, [{ key: 'video.web.scale', value: 2 }]);
    assert.equal(settings.video.web.fps, 25);
    assert.equal(sourceOf(sources, 'video.web.fps'), 'file');
    assert.equal(settings.video.web.scale, 2);
    assert.equal(sourceOf(sources, 'video.web.scale'), 'flag');
    // The file may set a channel's value back to null.
    assert.equal(settings.limits.aspect, null);
    assert.equal(sourceOf(sources, 'limits.aspect'), 'file');
    assert.equal(settings.limits.max_seconds, CHANNELS.x.values['limits.max_seconds']!.value);
    assert.equal(sourceOf(sources, 'limits.max_seconds'), 'channel:x');
    assert.equal(sourceOf(sources, 'video.web.crf'), 'default');
  });

  it('takes the channel from --channel over the file, and --set channel=null drops it', () => {
    const flagged = resolveSettings({ channel: 'x' }, flagOverrides({ set: [], channel: 'slack' }));
    assert.equal(flagged.settings.channel, 'slack');
    assert.equal(sourceOf(flagged.sources, 'channel'), 'flag');
    assert.equal(sourceOf(flagged.sources, 'deliveries'), 'channel:slack');
    assert.equal(sourceOf(flagged.sources, 'video.web.scale'), 'default');

    const dropped = resolveSettings({ channel: 'x' }, flagOverrides({ set: ['channel=null'] }));
    assert.equal(dropped.settings.channel, null);
    assert.ok(dropped.sources.every((s) => !s.source.startsWith('channel:')));
  });

  it('applies to a scenario, whose own values still win', () => {
    const scenario = parseScenario(
      'channel: github-readme\nvideo:\n  gif: {fps: 50}\nsteps:\n  - run: ls\n',
      'demo.yaml',
    );
    assert.deepEqual(scenario.deliveries, CHANNELS['github-readme'].values.deliveries.value);
    assert.equal(scenario.video.gif.fps, 50);
    assert.equal(sourceOf(scenario.sources, 'video.gif.fps'), 'file');
    assert.equal(sourceOf(scenario.sources, 'video.webp.fps'), 'channel:github-readme');
  });

  it('refuses an unknown channel by name', () => {
    assert.throws(
      () => resolveSettings({ channel: 'myspace' }, [], 'demo.yaml'),
      /demo\.yaml: invalid settings\n {2}channel:/,
    );
  });
});

describe('channel guides', () => {
  const keys = settingKeys();

  it('every channel has a guide, listed among the topics', () => {
    const topics = guideTopics().map((t) => t.topic);
    for (const name of CHANNEL_NAMES) {
      assert.ok(topics.includes(name), `docs/guide/${name}.md`);
    }
  });

  it('each guide takes its profile’s values from the code, setting none of them in prose', () => {
    for (const name of CHANNEL_NAMES) {
      const source = readFileSync(join(GUIDE_DIR, `${name}.md`), 'utf8');
      assert.equal(source.split('{{values}}').length, 2, `${name}.md holds {{values}} once`);
      const own = new Set(channelEntries(name).map(([key]) => key));
      // A setting may be named in prose, but never given one of the profile's values.
      for (const match of source.matchAll(/([\w.]+)\s*[=:]\s*[^\s`|,]+/g)) {
        assert.ok(!own.has(match[1]!), `${name}.md restates ${match[0]}`);
      }
      // A setting it names must exist.
      for (const match of source.matchAll(/`((?:video|limits|terminal|publish)\.[\w.]+)`/g)) {
        assert.ok(keys.includes(match[1]!), `${name}.md names ${match[1]}, not a setting`);
      }
      const { text } = renderGuide(name);
      for (const [key, { value, why }] of channelEntries(name)) {
        assert.ok(text.includes(`| \`${key}\` | \`${show(value)}\``), `${name}: ${key}`);
        assert.ok(text.includes(why), `${name}: ${key}'s reason`);
      }
    }
  });

  it('each guide records its sources, with the date each was checked, and what is unverified', () => {
    for (const name of CHANNEL_NAMES) {
      const source = readFileSync(join(GUIDE_DIR, `${name}.md`), 'utf8');
      for (const heading of [
        '## What to Make',
        '## Host and Embed',
        '## Verified',
        '## Not Yet Verified',
      ]) {
        assert.ok(source.includes(`\n${heading}\n`), `${name}.md has ${heading}`);
      }
      const facts = source.split('\n').filter((line) => /^\| (?!Fact|---)/.test(line));
      assert.ok(facts.length > 0, `${name}.md lists platform facts`);
      for (const fact of facts) {
        // A row's source carries its date, or is `same` as the row above, or is none.
        assert.match(
          fact,
          /\d{4}-\d{2}-\d{2}|`vidtk guide|\| (?:none|same)\b/,
          `${name}.md: ${fact}`,
        );
      }
    }
  });
});

describe('channel limits', () => {
  const extent = { width: 2400, height: 800, frames: 600, fps: 60 };

  it('warns past the length and outside the shape, naming what to change', () => {
    const warnings = limitWarnings(extent, { max_seconds: 5, aspect: [0.5, 2.39] });
    assert.equal(warnings.length, 2);
    assert.match(warnings[0]!, /10\.0 s, over limits\.max_seconds \(5 s\)/);
    assert.match(
      warnings[1]!,
      /3:1, outside limits\.aspect \(1:2 to 2\.39:1\).*fewer terminal\.cols/,
    );
    assert.match(
      limitWarnings({ ...extent, width: 200 }, { max_seconds: null, aspect: [0.5, 2] })[0]!,
      /1:4.*more terminal\.cols/,
    );
  });

  it('warns when a delivery is larger than the channel takes, naming what to change', () => {
    const limits = { ...resolveSettings({}).settings.limits, max_width: 1280, max_height: 1024 };
    const wide = sizeWarnings({ width: 1400, height: 800 }, limits, 'web');
    assert.equal(wide.length, 1);
    assert.match(
      wide[0]!,
      /1400x800 px, over limits\.max_width \(1280 px\).*video\.web\.scale.*terminal\.cols/,
    );
    const tall = sizeWarnings({ width: 1000, height: 1100 }, limits, 'gif');
    assert.match(
      tall[0]!,
      /over limits\.max_height \(1024 px\).*video\.gif\.width.*terminal\.rows/,
    );
    assert.deepEqual(sizeWarnings({ width: 1280, height: 1024 }, limits, 'web'), []);
    assert.deepEqual(sizeWarnings({}, limits, 'web'), [], 'no size known, no warning');
  });

  it('holds X to the size its API takes, as its guide says it does', () => {
    // The guide claims a video the profile makes fits both of X's pages; the size is the
    // one limit a take's columns can break, so the profile must check it.
    const { limits } = resolveSettings({ channel: 'x' }).settings;
    assert.deepEqual([limits.max_width, limits.max_height], [1280, 1024]);
    // A default take, 100 columns, renders wider than that at 1x.
    assert.equal(sizeWarnings({ width: 1400, height: 800 }, limits, 'web').length, 1);
  });

  it('allows the exact shapes a channel names, at either end', () => {
    for (const [channel, widest] of [
      ['x', 2.39],
      ['linkedin', 2.4],
    ] as const) {
      const { limits } = resolveSettings({ channel }).settings;
      for (const [width, height] of [
        [100 * widest, 100],
        [100, 100 * widest],
      ]) {
        assert.deepEqual(
          limitWarnings({ width: width!, height: height!, frames: 1, fps: 1 }, limits),
          [],
          `${channel} at ${String(width)}x${String(height)}`,
        );
      }
    }
  });

  it('says nothing within the limits or with none set', () => {
    assert.deepEqual(limitWarnings(extent, { max_seconds: 10, aspect: [1, 3] }), []);
    assert.deepEqual(limitWarnings(extent, { max_seconds: null, aspect: null }), []);
  });

  it('writes a shape as people do', () => {
    assert.equal(formatAspect(2.39), '2.39:1');
    assert.equal(formatAspect(1 / 2.4), '1:2.4');
    assert.equal(formatAspect(16 / 9), '1.78:1');
  });
});
