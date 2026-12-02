---
type: is
id: is-01m8why48r24wm2ny9my6wqb10
title: "#3 review H1: GitHub guide prune example deletes the live set"
kind: bug
status: open
priority: 1
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:47.030Z
updated_at: 2026-12-02T23:37:47.030Z
---
docs/guide/github.md:133-136 runs referenced once per README; union deletes main live set. Fix: one call naming every README; test.
