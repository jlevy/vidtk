---
type: is
id: is-01m8why8t7r60139mmmaekh5r7
title: "#4 review M1: page helper fetch wrapper throws for fetch(location) and similar"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:37:51.685Z
updated_at: 2026-12-02T23:37:51.685Z
---
helper.ts:437-438 raw.startsWith. Fix: request?.url ?? String(input); try/catch logging.
