---
type: is
id: is-01m8why8t7r60139mmmaekh5r7
title: "#4 review M1: page helper fetch wrapper throws for fetch(location) and similar"
kind: bug
status: closed
priority: 2
version: 3
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:51.685Z
updated_at: 2026-12-03T01:10:57.225Z
started_at: 2026-12-03T00:46:27.457Z
closed_at: 2026-12-03T01:10:57.220Z
close_reason: fixed in b1a851d on phase-2-gui-core
resolution: null
duplicate_of: null
---
helper.ts:437-438 raw.startsWith. Fix: request?.url ?? String(input); try/catch logging.
