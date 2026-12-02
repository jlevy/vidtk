// A file the lint floor must reject. scripts/check-eslint-contract.ts lints it and requires every rule in its PROBE_TS list to report here.
// Nothing imports it; ESLint's own run ignores this directory.
import * as fs from 'node:fs';
import { writeFileSync } from 'node:fs';

async function later(): Promise<number> {
  return Promise.resolve(1);
}

export function probe(flag: boolean, kind: 'a' | 'b'): void {
  if (flag) writeFileSync('probe', 'bytes');
  fs.appendFileSync('probe', 'bytes');
  later();
  switch (kind) {
    case 'a':
      break;
  }
  if (/\x07/.test('bell')) {
    return;
  }
}
