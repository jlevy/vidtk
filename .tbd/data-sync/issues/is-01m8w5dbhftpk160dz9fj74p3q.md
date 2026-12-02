---
type: is
id: is-01m8w5dbhftpk160dz9fj74p3q
title: "Tests: scrub GIT_* and other redirecting variables, and scope the 20 s timeout"
kind: task
status: closed
priority: 2
version: 5
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dbwf3kj3y4dqecdz1gza
  - type: blocks
    target: is-01m8w5dsyhm1tkcy6d8rh20xy1
  - type: blocks
    target: is-01m8w5exj68k8hgycq8fd5vhdj
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:54.510Z
updated_at: 2026-12-02T22:03:56.246Z
closed_at: 2026-12-02T22:03:56.246Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
general-testing-rules, Tests Run in an Environment Nobody Chose and Raise a Timeout Only With a Recorded Measurement. tests/provenance.test.ts:9-22 and tests/publish.test.ts:44 spawn git with the inherited environment, so a run from a pre-push hook in a linked worktree could act on the real repository. vitest.config.ts:8 raises testTimeout to 20 s globally without a measurement. Add a setup file that removes GIT_* (and HOME-style overrides the suite controls), and scope the raise to the spawning suites with the measured times.
