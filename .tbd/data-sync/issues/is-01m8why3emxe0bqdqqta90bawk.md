---
type: is
id: is-01m8why3emxe0bqdqqta90bawk
title: "#2 review M5: verify ignores video.fps and assumes 60"
kind: bug
status: in_progress
priority: 2
version: 2
delegate: claude-code@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
hold: null
hold_until: null
created_at: 2026-12-02T23:37:46.194Z
updated_at: 2026-12-02T23:58:47.607Z
started_at: 2026-12-02T23:58:47.589Z
---
verify.ts:14; guide says video.fps is verify rate. Fix: fps from masterInfo.
