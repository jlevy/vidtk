---
type: is
id: is-01m8xkznhc3fqmywpgs63km83f
title: Make the calibration integration test independent of host refresh
kind: bug
status: in_progress
priority: 2
version: 3
delegate: codex@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01m8ygjamftxxa29hg4m6abt2h
parent_id: is-01m8xk3dasnm7ptr076t9vzp83
hold: null
hold_until: null
created_at: 2026-12-03T09:32:49.067Z
updated_at: 2026-12-03T18:14:51.417Z
started_at: 2026-12-03T18:14:51.417Z
---
PR #23 run 47072296199 failed an assumed 60 Hz assertion on Ubuntu before validating calibration shape. Check test output against the measured reference, prove known defect sizing with deterministic fixtures, and keep live results as environment-specific evidence.
