---
type: is
id: is-01m8whyhhm7kc65890rpe9xgas
title: "#6 review M4: stepped camera wait fails on wall-clock bound at ~9 s page time"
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
created_at: 2026-12-02T23:38:00.620Z
updated_at: 2026-12-03T02:26:36.003Z
started_at: 2026-12-03T01:03:23.465Z
closed_at: 2026-12-03T02:26:36.003Z
close_reason: Fixed in the reviewed vidtk stack merged at 06de66076af0fb2535713c83aea724dfb95ca279. The interruption, staged-retake, stepped-wait, and verifier coverage regressions passed, and both final PR workflows succeeded.
resolution: null
duplicate_of: null
---
driver.ts:371-376. Fix: bound by steps when clock is virtual.
