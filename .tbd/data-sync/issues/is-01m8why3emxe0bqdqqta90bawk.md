---
type: is
id: is-01m8why3emxe0bqdqqta90bawk
title: "#2 review M5: verify ignores video.fps and assumes 60"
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
created_at: 2026-12-02T23:37:46.194Z
updated_at: 2026-12-03T00:10:21.329Z
started_at: 2026-12-02T23:58:47.589Z
closed_at: 2026-12-03T00:10:21.316Z
close_reason: fixed in 1dac7f8 on phase-1-settings
resolution: null
duplicate_of: null
---
verify.ts:14; guide says video.fps is verify rate. Fix: fps from masterInfo.
