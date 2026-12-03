---
type: is
id: is-01m8why0pv85jc48qzgxmwwkva
title: "#2 review M3: unknown top-level keys in a settings file silently dropped"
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
created_at: 2026-12-02T23:37:43.385Z
updated_at: 2026-12-03T00:10:19.081Z
started_at: 2026-12-02T23:58:45.596Z
closed_at: 2026-12-03T00:10:19.073Z
close_reason: fixed in 1dac7f8 on phase-1-settings
resolution: null
duplicate_of: null
---
settings.ts:432-434 picked: typos like vidoe: ignored. Fix: drop only scenario keys, reject others.
