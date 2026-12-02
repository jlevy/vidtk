---
type: is
id: is-01m8whxtw1r0xr3qbrcnq1647q
title: "#1 review M2: capture error paths leave Chrome, server or ffmpeg running; vidtk hangs"
kind: bug
status: closed
priority: 2
version: 3
delegate: claude-code@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:37.405Z
updated_at: 2026-12-02T23:52:28.502Z
started_at: 2026-12-02T23:50:06.301Z
closed_at: 2026-12-02T23:52:28.501Z
close_reason: fixed in f6a9dfa on phase-1-terminal-npm
resolution: null
duplicate_of: null
---
capture.ts:152-170 mkdirSync before try; after ffmpeg spawn any throw leaves ffmpeg alive. Fix: all inside try; kill ffmpeg in catch; backstop exit.
