---
type: is
id: is-01m8ygjamftxxa29hg4m6abt2h
title: Ship experimental calibration capture and replay from a clean install
kind: feature
status: closed
priority: 2
version: 4
spec_path: docs/project/research/research-2026-12-03-calibration-stall-analysis.md
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-03T17:52:20.623Z
updated_at: 2026-12-03T19:21:59.554Z
started_at: 2026-12-03T18:14:51.424Z
closed_at: 2026-12-03T19:21:59.553Z
close_reason: "Merged vidtk #26 at f9db30f. The two-control calibration, app audit, offline replay, and agent workflow passed all 13 checks and downstream Chrome and WKWebView smoke tests."
resolution: null
duplicate_of: null
---
Extract the stage, raw research report, and offline replay from #19 onto main. Include the exact vidtk-cli tarball clean-install test. Keep per-control observations and capture diagnostics. Qualify native capture separately before advertising it.
