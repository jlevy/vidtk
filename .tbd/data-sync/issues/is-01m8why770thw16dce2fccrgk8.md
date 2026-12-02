---
type: is
id: is-01m8why770thw16dce2fccrgk8
title: "#3 review M6: comment markers inside inline code treated as real; embed corrupts prose"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:50.041Z
updated_at: 2026-12-02T23:37:50.041Z
---
readme.ts:39-40 HIDDEN regex. Fix: strip code spans; markers on own line.
