---
type: is
id: is-01m8whxyjd6dhdvwsmb8a577at
title: "#2 review M1: video.web.level refuses 4.1 written as YAML number"
kind: bug
status: closed
priority: 2
version: 3
delegate: claude-code@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:41.188Z
updated_at: 2026-12-03T00:10:17.206Z
started_at: 2026-12-02T23:58:43.489Z
closed_at: 2026-12-03T00:10:17.203Z
close_reason: fixed in 1dac7f8 on phase-1-settings
resolution: null
duplicate_of: null
---
settings.ts:260 enum strings only. Fix: preprocess numbers to toFixed(1).
