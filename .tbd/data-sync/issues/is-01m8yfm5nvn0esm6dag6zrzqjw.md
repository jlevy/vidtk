---
type: is
id: is-01m8yfm5nvn0esm6dag6zrzqjw
title: Exclude failed or mismatched calibration takes from profile claims
kind: bug
status: closed
priority: 2
version: 4
delegate: codex@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01m8ygjamftxxa29hg4m6abt2h
parent_id: is-01m8yfawe1122h0w48aqg399qw
hold: null
hold_until: null
review: null
created_at: 2026-12-03T17:35:52.505Z
updated_at: 2026-12-03T19:21:59.009Z
started_at: 2026-12-03T18:14:51.410Z
closed_at: 2026-12-03T19:21:59.008Z
close_reason: "Merged in vidtk #26. Invalid, incomplete, or mismatched controls leave usable raw app observations and an explicit unverified result."
resolution: null
duplicate_of: null
---
On #23 a809726, a readable take marked ok:false with a reported failure produces a 100/100 score and no failed_runs entry. When a failed first run names the macOS window camera, the only measured Chrome run inherits that macOS identity and returns a normal score. Treat successful compatible receipts as the only basis for profile aggregation, preserve partial results as explicitly invalid evidence, include per-run identity/failure facts, and reject or segregate mixed captures. Tests should cover failed first run and a mixed otherwise successful directory.
