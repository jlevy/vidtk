---
type: is
id: is-01m8whyg11myrebbt96tj31028
title: "#6 review M3: render Chromes and the launching take Chrome never registered for cleanup"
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
created_at: 2026-12-02T23:37:59.063Z
updated_at: 2026-12-03T00:58:53.626Z
started_at: 2026-12-03T00:58:53.625Z
---
render/gui.ts captureStage, renderGuiStill; Promise.all leaks. Fix: register in launchChrome; allSettled.
