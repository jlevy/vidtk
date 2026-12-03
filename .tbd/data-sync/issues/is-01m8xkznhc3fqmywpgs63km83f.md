---
type: is
id: is-01m8xkznhc3fqmywpgs63km83f
title: Make the calibration integration test independent of host refresh
kind: bug
status: closed
priority: 2
version: 4
delegate: codex@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01m8ygjamftxxa29hg4m6abt2h
parent_id: is-01m8xk3dasnm7ptr076t9vzp83
hold: null
hold_until: null
review: null
created_at: 2026-12-03T09:32:49.067Z
updated_at: 2026-12-03T19:21:59.282Z
started_at: 2026-12-03T18:14:51.417Z
closed_at: 2026-12-03T19:21:59.281Z
close_reason: "Merged in vidtk #26. Linux and macOS GUI zero-install tests exercise bundled calibration, audit, replay, and skill installation."
resolution: null
duplicate_of: null
---
PR #23 run 47072296199 failed an assumed 60 Hz assertion on Ubuntu before validating calibration shape. Check test output against the measured reference, prove known defect sizing with deterministic fixtures, and keep live results as environment-specific evidence.
