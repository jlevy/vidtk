import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    // vitest's 5 s default test timeout holds: the slowest unit test took 1.0 s on
    // 2026-12-02 (tests/cli.test.ts, which spawns the compiled CLI). The e2e files that
    // launch browsers raise it for themselves.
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
