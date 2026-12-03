---
type: is
id: is-01m8whyejpwre5e03qy5kyagy3
title: "#6 review H2: take -o deletes any directory recursively"
kind: bug
status: closed
priority: 1
version: 3
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:57.588Z
updated_at: 2026-12-03T02:26:35.989Z
started_at: 2026-12-03T00:58:08.160Z
closed_at: 2026-12-03T02:26:35.989Z
close_reason: Fixed in the reviewed vidtk stack merged at 06de66076af0fb2535713c83aea724dfb95ca279. The interruption, staged-retake, stepped-wait, and verifier coverage regressions passed, and both final PR workflows succeeded.
resolution: null
duplicate_of: null
---
gui/take.ts:154 rmSync(out). -o . empties cwd. Fix: only absent/empty/take dir; temp sibling + rename.
