---
type: is
id: is-01m8whydj02atyf7st4b4vfsr5
title: "#6 review H1: unhandled rejections in both cameras crash vidtk and skip cleanup"
kind: bug
status: in_progress
priority: 1
version: 2
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
created_at: 2026-12-02T23:37:56.542Z
updated_at: 2026-12-03T00:58:08.143Z
started_at: 2026-12-03T00:58:08.142Z
---
camera-stepped.ts:87-101 timer; camera-screencast.ts:86 writes. Leaves Chrome and detached server running.
