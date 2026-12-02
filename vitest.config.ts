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
      // A floor from the guidelines' starting point, not a target: most of the pipeline
      // needs asciinema, Chrome, and ffmpeg, and its coverage comes from the e2e run.
      thresholds: { statements: 50, branches: 50, functions: 50, lines: 50 },
    },
  },
});
