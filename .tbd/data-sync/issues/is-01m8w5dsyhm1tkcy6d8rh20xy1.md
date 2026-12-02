---
type: is
id: is-01m8w5dsyhm1tkcy6d8rh20xy1
title: "Coverage: reach the guideline's starting floor (70/65/70/70) and keep the ratchet"
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:09.264Z
updated_at: 2026-12-02T21:52:29.591Z
---
typescript-code-coverage, Recommended Thresholds. vitest.config.ts:18 sets 51/48/51/51 because the CLI tests run the built binary in a subprocess and the take, capture, and delivery paths run only in e2e. Measure per file, add unit tests for uncovered modules, count the CLI subprocess runs where that is honest, and raise the thresholds; never lower them.

## Notes

PR #8: coverage 65.81/62.27/68.86/65.49 (statements/branches/functions/lines), identical on every CI test leg; ratchet raised to 65/62/68/65 in vitest.config.ts. The 70/65/70/70 floor is not reached: take, capture, and delivery need asciinema, Chrome, and ffmpeg, which only e2e reaches.
