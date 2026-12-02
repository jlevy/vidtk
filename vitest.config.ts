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
      // A ratchet, not a target: set just below the unit run measured on 2026-12-01
      // (34% lines, 30% functions, 32% branches). The take, capture, and delivery
      // paths need asciinema, Chrome, and ffmpeg, so only the e2e job reaches them.
      // Raise these as tests are added; never lower them.
      thresholds: { statements: 33, branches: 31, functions: 29, lines: 33 },
    },
  },
});
