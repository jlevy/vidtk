#!/usr/bin/env node
/**
 * The installed entry (`bin` in package.json): CommonJS, so it runs before the ES module
 * graph loads, and enables Node's on-disk compile cache for that graph, then loads
 * `main.js`. The cache lives in Node's default place under the temporary directory, never
 * in the package. Measured on 2026-12-02 (Apple silicon, Node 24.19.0, 40 interleaved
 * pairs, warm cache, load average 15): median `--version` 249 ms direct and 246 ms here,
 * `--help` 289 ms and 274 ms. The gain is within that machine's noise; it grows with the
 * module graph, and costs one small file. To rerun, compare
 * `node dist/src/cli/main.js --help` with `node dist/src/cli/bin.cjs --help`.
 */

import nodeModule = require('node:module');

nodeModule.enableCompileCache();
void import('./main.js');
