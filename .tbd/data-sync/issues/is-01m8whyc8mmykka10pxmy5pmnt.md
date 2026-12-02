---
type: is
id: is-01m8whyc8mmykka10pxmy5pmnt
title: "#5 review M1: X profile claims 1280x1024 but nothing bounds width"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:55.198Z
updated_at: 2026-12-02T23:37:55.198Z
---
channels.ts:185-188, x.md:4-5. Fix: max_width/max_height limit warning or drop the claim.
