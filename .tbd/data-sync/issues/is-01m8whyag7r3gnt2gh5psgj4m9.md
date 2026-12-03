---
type: is
id: is-01m8whyag7r3gnt2gh5psgj4m9
title: "#4 review M3: composeStage cannot compose a zoom at fractional window x scale"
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
created_at: 2026-12-02T23:37:53.411Z
updated_at: 2026-12-03T01:10:58.454Z
started_at: 2026-12-03T00:48:32.274Z
closed_at: 2026-12-03T01:10:58.451Z
close_reason: fixed in b1a851d on phase-2-gui-core
resolution: null
duplicate_of: null
---
composition.ts:213-225. Fix: use camera frame size or require integral; clearer decode error.
