---
type: is
id: is-01m8why770thw16dce2fccrgk8
title: "#3 review M6: comment markers inside inline code treated as real; embed corrupts prose"
kind: bug
status: closed
priority: 2
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
review: null
created_at: 2026-12-02T23:37:50.041Z
updated_at: 2026-12-03T00:32:01.544Z
closed_at: 2026-12-03T00:32:01.543Z
close_reason: fixed in c92f696 on phase-3-publish
resolution: null
duplicate_of: null
---
readme.ts:39-40 HIDDEN regex. Fix: strip code spans; markers on own line.
