---
type: is
id: is-01m8why0pv85jc48qzgxmwwkva
title: "#2 review M3: unknown top-level keys in a settings file silently dropped"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:43.385Z
updated_at: 2026-12-02T23:37:43.385Z
---
settings.ts:432-434 picked: typos like vidoe: ignored. Fix: drop only scenario keys, reject others.
