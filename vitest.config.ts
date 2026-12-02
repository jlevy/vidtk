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
      // the in-process publishing and GUI command tests and the page helper run against a
      // stand-in document (68.4% statements, 67.9% lines, 72.0% functions, 62.0% branches).
      // The take, capture, and delivery paths need asciinema, Chrome, and ffmpeg, so only
      // the e2e jobs reach them. Raise these as tests are added; never lower them.
      thresholds: { statements: 68, branches: 61, functions: 71, lines: 67 },
    },
  },
});
