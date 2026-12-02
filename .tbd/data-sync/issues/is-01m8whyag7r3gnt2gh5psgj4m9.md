---
type: is
id: is-01m8whyag7r3gnt2gh5psgj4m9
title: "#4 review M3: composeStage cannot compose a zoom at fractional window x scale"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:37:53.411Z
updated_at: 2026-12-02T23:37:53.411Z
---
composition.ts:213-225. Fix: use camera frame size or require integral; clearer decode error.
