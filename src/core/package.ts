/** vidtk's own manifest, read once from the installed package: its version and Node floor. */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PACKAGE_ROOT } from './paths.js';

const MANIFEST = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as {
  version: string;
  engines: { node: string };
};

export const VERSION: string = MANIFEST.version;

/** A `>=x.y.z` range's floor as numbers, or an error naming the range it cannot read. */
export function rangeFloor(range: string): [number, number, number] {
  const match = /^>=\s*(\d+)\.(\d+)\.(\d+)$/.exec(range.trim());
  if (!match) {
    throw new Error(`engines.node is "${range}"; vidtk reads only a >=x.y.z range`);
  }
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

/** The oldest Node vidtk runs on: `engines.node` in package.json, the one place it is set. */
export const NODE_FLOOR: readonly [number, number, number] = rangeFloor(MANIFEST.engines.node);

/** Whether a Node version such as `22.12.0` (or `v22.12.0`) is at or above `floor`. */
export function meetsFloor(version: string, floor: readonly number[] = NODE_FLOOR): boolean {
  const parts = version.replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < floor.length; i++) {
    const have = parts[i] ?? 0;
    if (have !== floor[i]) {
      return have > floor[i]!;
    }
  }
  return true;
}
