---
type: is
id: is-01m8whxzkch51r4shx2qnxwjhz
title: "#2 review M2: --set values starting with # become YAML comments"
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
created_at: 2026-12-02T23:37:42.250Z
updated_at: 2026-12-03T00:10:18.052Z
started_at: 2026-12-02T23:58:44.414Z
closed_at: 2026-12-03T00:10:18.048Z
close_reason: fixed in 1dac7f8 on phase-1-settings
resolution: null
duplicate_of: null
---
settings.ts:390: --set terminal.theme.foreground=#ffffff → null; text after space-# dropped.
