---
type: is
id: is-01m8whxss1wqak9qkmvvwqg1g5
title: "#1 review H1: Chrome launched without --no-sandbox and --disable-dev-shm-usage (fails as root, in Docker)"
kind: bug
status: in_progress
priority: 1
version: 2
delegate: claude-code@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
hold: null
hold_until: null
created_at: 2026-12-02T23:37:36.287Z
updated_at: 2026-12-02T23:50:06.009Z
started_at: 2026-12-02T23:50:06.008Z
---
chrome.ts:60-85 CAPTURE_ARGS lacks flags Playwright 1.63 passed. Fix: add both (no-sandbox always or when root); test against Playwright switch list.
