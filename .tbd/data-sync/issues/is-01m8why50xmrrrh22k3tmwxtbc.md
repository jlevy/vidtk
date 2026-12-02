---
type: is
id: is-01m8why50xmrrrh22k3tmwxtbc
title: "#3 review M2: referenced joins files before hiding; unclosed fence hides later files"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:47.804Z
updated_at: 2026-12-02T23:37:47.804Z
---
cli/commands/referenced.ts:82. Fix: per-file referencedSets.
