---
type: is
id: is-01m8whyhhm7kc65890rpe9xgas
title: "#6 review M4: stepped camera wait fails on wall-clock bound at ~9 s page time"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:38:00.620Z
updated_at: 2026-12-02T23:38:00.620Z
---
driver.ts:371-376. Fix: bound by steps when clock is virtual.
