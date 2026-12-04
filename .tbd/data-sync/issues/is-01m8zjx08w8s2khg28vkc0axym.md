---
type: is
id: is-01m8zjx08w8s2khg28vkc0axym
title: Add an opt-in idle limit for terminal recordings
kind: feature
status: closed
priority: 2
version: 5
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-04T03:52:22.043Z
updated_at: 2026-12-04T05:37:35.879Z
started_at: 2026-12-04T03:52:39.753Z
closed_at: 2026-12-04T05:37:35.878Z
close_reason: "Merged in PR #31 as 582a869. All 13 main-branch CI jobs passed, and the README, npm release, and demo assets were verified."
resolution: null
duplicate_of: null
---
Shorten silent terminal playback gaps while keeping original casts and real timings. Explain the self-recording demo guard.

## Notes

PR #31 is mergeable and all 13 GitHub checks passed. The idle cap keeps the raw cast and real command times.
