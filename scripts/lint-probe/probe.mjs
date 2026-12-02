// A JavaScript file the lint floor must reject. scripts/check-eslint-contract.ts lints it and
// requires every rule in its PROBE_JS list to
// report here.
import { writeFileSync } from 'node:fs';

const unused = 1;

export function probe(flag) {
  if (flag) writeFileSync('probe', 'bytes');
}
