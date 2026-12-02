/** The manifest is the one source of vidtk's Node floor, which `doctor` checks against. */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'vitest';
import { meetsFloor, NODE_FLOOR, rangeFloor } from '../src/core/package.js';
import { PACKAGE_ROOT } from '../src/core/paths.js';

describe('Node floor', () => {
  it('is read from engines.node', () => {
    const { engines } = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as {
      engines: { node: string };
    };
    assert.deepEqual(NODE_FLOOR, rangeFloor(engines.node));
    assert.throws(() => rangeFloor('^22'), /engines\.node is "\^22"/);
  });

  it('compares every part of a version, not only the major', () => {
    const floor = [22, 12, 0];
    assert.ok(meetsFloor('22.12.0', floor));
    assert.ok(meetsFloor('v22.12.1', floor));
    assert.ok(meetsFloor('24.0.0', floor));
    assert.ok(!meetsFloor('22.11.9', floor), 'the minor counts');
    assert.ok(!meetsFloor('21.99.0', floor));
  });
});
