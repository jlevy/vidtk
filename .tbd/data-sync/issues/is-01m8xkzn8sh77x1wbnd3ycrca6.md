---
type: is
id: is-01m8xkzn8sh77x1wbnd3ycrca6
title: Protect calibration takes and harden RGB input before integration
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
created_at: 2026-12-03T09:32:48.793Z
updated_at: 2026-12-03T18:14:51.400Z
started_at: 2026-12-03T18:14:51.398Z
---
PR #19 clearCalibration deletes a recognized take even when it contains arbitrary extra files, bypassing guiTake protections. The calibration RGB decoder must reuse the guarded file/directory paths and checked image input from Phase A. Preserve prior calibration output on failed refresh, test user files and interrupted runs.
