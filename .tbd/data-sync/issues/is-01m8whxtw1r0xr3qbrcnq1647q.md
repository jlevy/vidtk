---
type: is
id: is-01m8whxtw1r0xr3qbrcnq1647q
title: "#1 review M2: capture error paths leave Chrome, server or ffmpeg running; vidtk hangs"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T23:37:37.405Z
updated_at: 2026-12-02T23:37:37.405Z
---
capture.ts:152-170 mkdirSync before try; after ffmpeg spawn any throw leaves ffmpeg alive. Fix: all inside try; kill ffmpeg in catch; backstop exit.
