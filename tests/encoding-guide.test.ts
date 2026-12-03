/**
 * The encoding guide restates each setting's default, so this pins every copy to
 * `DEFAULTS`: each setting has exactly one row, and a default shown as a code span equals
 * the value `vidtk settings` prints. A cell may instead name a constant ("see `THEME`"),
 * which restates nothing. The Channels table restates each channel profile, so it is
 * pinned to `CHANNELS` the same way: one row per channel, its deliveries, and every
 * value it sets.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { CHANNEL_NAMES, channelEntries, CHANNELS } from '../src/core/channels.js';
import { DEFAULTS, getPath, settingKeys } from '../src/core/settings.js';

const guide = readFileSync(join(PACKAGE_ROOT, 'docs/guide/encoding.md'), 'utf8');
const rows = [...guide.matchAll(/^\| `([\w.]+)` \| ([^|]*) \|/gm)].map((m) => ({
  key: m[1]!,
  shown: m[2]!.trim(),
}));
/** A default as `vidtk settings` prints it. */
const show = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

/** Channel rows: `| [\`name\`](name.md) | \`deliveries\` | \`key=value\`, ... |`. */
const channelRows = [
  ...guide.matchAll(/^\| \[`([\w-]+)`\]\(([\w-]+)\.md\) \| `([^`]*)` \| (.*) \|$/gm),
].map((m) => ({
  name: m[1]!,
  link: m[2]!,
  deliveries: m[3]!,
  values:
    m[4] === '(none)' ? [] : [...m[4]!.matchAll(/`([\w.]+)=([^`]*)`/g)].map((v) => [v[1]!, v[2]!]),
}));

describe('encoding guide', () => {
  it('has one row for every setting, and no other', () => {
    const keys = rows.map((r) => r.key).filter((k) => !k.includes('=')); // skip measurement rows
    assert.deepEqual([...keys].sort(), [...settingKeys()].sort());
    assert.equal(new Set(keys).size, keys.length, 'a setting is listed twice');
  });

  it('has one Channels row for each channel profile, as the code has it', () => {
    assert.deepEqual(
      channelRows.map((r) => r.name),
      [...CHANNEL_NAMES],
    );
    for (const row of channelRows) {
      const name = row.name as (typeof CHANNEL_NAMES)[number];
      assert.equal(row.link, name, `${name} links its own guide`);
      assert.equal(row.deliveries, CHANNELS[name].values.deliveries.value.join(' '), name);
      const values = channelEntries(name)
        .filter(([key]) => key !== 'deliveries')
        .map(([key, { value }]) => [key, show(value)]);
      assert.deepEqual(row.values, values, `${name}: its values, in its order`);
    }
  });

  it('shows each default as the code has it, or names its constant', () => {
    for (const { key, shown } of rows) {
      const code = /^`([^`]*)`$/.exec(shown);
      if (code) {
        assert.equal(code[1], show(getPath(DEFAULTS, key)), key);
      } else {
        assert.match(shown, /^see `[A-Z_]+`$/, `${key}: a default is a code span or a constant`);
      }
    }
  });
});
