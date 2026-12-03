---
type: is
id: is-01m8why50xmrrrh22k3tmwxtbc
title: "#3 review M2: referenced joins files before hiding; unclosed fence hides later files"
kind: bug
status: closed
priority: 2
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
review: null
created_at: 2026-12-02T23:37:47.804Z
updated_at: 2026-12-03T00:32:00.588Z
closed_at: 2026-12-03T00:32:00.587Z
close_reason: fixed in c92f696 on phase-3-publish
resolution: null
duplicate_of: null
---
cli/commands/referenced.ts:82. Fix: per-file referencedSets.
