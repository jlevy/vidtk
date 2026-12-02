---
type: is
id: is-01m8whxyjd6dhdvwsmb8a577at
title: "#2 review M1: video.web.level refuses 4.1 written as YAML number"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:41.188Z
updated_at: 2026-12-02T23:37:41.188Z
---
settings.ts:260 enum strings only. Fix: preprocess numbers to toFixed(1).
