/**
 * The encoding guide restates each setting's default, so this pins every copy to
 * `DEFAULTS`: each setting has exactly one row, and a default shown as a code span equals
 * the value `vidtk settings` prints. A cell may instead name a constant ("see `THEME`"),
 * which restates nothing.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { PACKAGE_ROOT } from '../src/core/paths.js';
import { DEFAULTS, getPath, settingKeys } from '../src/core/settings.js';

const guide = readFileSync(join(PACKAGE_ROOT, 'docs/encoding-guide.md'), 'utf8');
const rows = [...guide.matchAll(/^\| `([\w.]+)` \| ([^|]*) \|/gm)].map((m) => ({
  key: m[1]!,
  shown: m[2]!.trim(),
}));
/** A default as `vidtk settings` prints it. */
const show = (value: unknown): string =>
  typeof value === 'string' ? value : JSON.stringify(value);

describe('encoding guide', () => {
  it('has one row for every setting, and no other', () => {
    const keys = rows.map((r) => r.key).filter((k) => !k.includes('=')); // skip measurement rows
    assert.deepEqual([...keys].sort(), [...settingKeys()].sort());
    assert.equal(new Set(keys).size, keys.length, 'a setting is listed twice');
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
