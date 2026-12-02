---
type: is
id: is-01m8whxzkch51r4shx2qnxwjhz
title: "#2 review M2: --set values starting with # become YAML comments"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-02T23:37:42.250Z
updated_at: 2026-12-02T23:37:42.250Z
---
settings.ts:390: --set terminal.theme.foreground=#ffffff → null; text after space-# dropped.
