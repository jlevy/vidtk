import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { settingKeys } from '../src/core/settings.js';
import { budget, SIZE_KNOBS } from '../src/verify/budget.js';

describe('size budgets', () => {
  const file = join(mkdtempSync(join(tmpdir(), 'vidtk-budget-')), 'demo.gif');
  writeFileSync(file, Buffer.alloc(2_000));

  it('names only knobs that exist, frame rate first', () => {
    for (const knobs of Object.values(SIZE_KNOBS)) {
      assert.ok(
        knobs.every((k) => settingKeys().includes(k)),
        knobs.join(),
      );
      assert.match(knobs[0], /\.fps$/);
    }
  });

  it('advises only when a delivery is over its budget', () => {
    assert.equal(budget(file, 'gif', null).advice, null);
    assert.equal(budget(file, 'gif', 5_000).advice, null);
    const over = budget(file, 'gif', 1_000);
    assert.equal(over.bytes, 2_000);
    assert.match(over.advice ?? '', /lower video\.gif\.fps first, then video\.gif\.width/);
    assert.match(over.advice ?? '', /and lower video\.gif\.colors last/);
  });

  it('turns each quality knob the way that makes the file smaller', () => {
    // A higher CRF is lower quality and a smaller file; fewer colours or a lower WebP
    // quality is the same.
    assert.match(budget(file, 'web', 1_000).advice ?? '', /and raise video\.web\.crf last/);
    assert.match(budget(file, 'webm', 1_000).advice ?? '', /and raise video\.webm\.crf last/);
    assert.match(budget(file, 'webp', 1_000).advice ?? '', /and lower video\.webp\.quality last/);
  });
});
