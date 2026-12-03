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
      // A ratchet, not a target: set just below the unit run measured on 2026-12-02 on the
      // whole stack, the terminal and GUI backends together (61.3% statements, 61.1%
      // lines, 64.9% functions, 58.6% branches). The guideline's starting floor is
      // 70/65/70/70 (vt-ogve). The take, capture, and delivery paths need asciinema,
      // Chrome, and ffmpeg, so only the e2e jobs reach them: the Chrome backend, the GUI
      // take loop, and the stage are most of what the unit run leaves. Raise these as
      // tests are added; never lower them.
      thresholds: { statements: 61, branches: 58, functions: 64, lines: 61 },
    },
  },
});
