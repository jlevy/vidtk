---
type: is
id: is-01m8whyg11myrebbt96tj31028
title: "#6 review M3: render Chromes and the launching take Chrome never registered for cleanup"
kind: bug
status: closed
priority: 2
version: 3
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:59.063Z
updated_at: 2026-12-03T02:26:35.997Z
started_at: 2026-12-03T00:58:53.625Z
closed_at: 2026-12-03T02:26:35.997Z
close_reason: Fixed in the reviewed vidtk stack merged at 06de66076af0fb2535713c83aea724dfb95ca279. The interruption, staged-retake, stepped-wait, and verifier coverage regressions passed, and both final PR workflows succeeded.
resolution: null
duplicate_of: null
---
render/gui.ts captureStage, renderGuiStill; Promise.all leaks. Fix: register in launchChrome; allSettled.
