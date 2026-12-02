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
      // the in-process publishing, GUI, and audit command tests and the page helper's
      // frames and waits run against a stand-in document (60.9% statements, 60.6% lines,
      // 64.5% functions, 57.9% branches). The take, capture, and delivery paths need
      // asciinema, Chrome, and ffmpeg, so only the e2e jobs reach them: the Chrome backend,
      // the GUI take loop, and the stage this layer adds are why its floor is below the GUI
      // core's. Raise these as tests are added; never lower them.
      thresholds: { statements: 60, branches: 57, functions: 64, lines: 60 },
    },
  },
});
