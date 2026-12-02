---
type: is
id: is-01m8whyejpwre5e03qy5kyagy3
title: "#6 review H2: take -o deletes any directory recursively"
kind: bug
status: open
priority: 1
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:37:57.588Z
updated_at: 2026-12-02T23:37:57.588Z
---
gui/take.ts:154 rmSync(out). -o . empties cwd. Fix: only absent/empty/take dir; temp sibling + rename.
