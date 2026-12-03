---
type: is
id: is-01m8why9msdvhqyqpad6x399z2
title: "#4 review M2: bad selector or apostrophe argument stalls waits past their bound"
kind: bug
status: in_progress
priority: 2
version: 2
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
created_at: 2026-12-02T23:37:52.535Z
updated_at: 2026-12-03T00:46:27.469Z
started_at: 2026-12-03T00:46:27.469Z
---
helper.ts:120 quoted, :366-399 unmet unguarded. Fix: escape quote; catch per selector; deadline on throw.
