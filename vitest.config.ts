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
      // A ratchet, not a target: set just below the unit run measured on 2026-12-02
      // (41.0% statements, 40.7% lines, 43.5% functions, 38.0% branches). The take,
      // capture, and delivery paths need asciinema, Chrome, and ffmpeg, so only the e2e
      // jobs reach them. Raise these as tests are added; never lower them.
      thresholds: { statements: 40, branches: 37, functions: 42, lines: 40 },
    },
  },
});
