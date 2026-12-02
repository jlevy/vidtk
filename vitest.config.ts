import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // The command-line tests spawn the compiled CLI, and `take` runs it again inside
    // asciinema; a test run starts from `npm run build` (the `test` script).
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      reporter: ['text', 'json-summary', 'lcov'],
      // A ratchet, not a target: set just below the unit run measured on 2026-12-02, with
      // the in-process publishing command tests and members' own URLs (64.1% statements,
      // 63.7% lines, 67.8% functions, 59.2% branches). The take, capture, and delivery
      // paths need asciinema, Chrome, and ffmpeg, so only the e2e job reaches them. Raise
      // these as tests are added; never lower them.
      thresholds: { statements: 64, branches: 59, functions: 67, lines: 63 },
    },
  },
});
