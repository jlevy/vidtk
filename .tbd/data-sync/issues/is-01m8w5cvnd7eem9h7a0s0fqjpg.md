---
type: is
id: is-01m8w5cvnd7eem9h7a0s0fqjpg
title: "Chrome screencast camera: publish frames through a named write, not node:fs/promises writeFile"
kind: task
status: closed
priority: 2
version: 3
labels:
  - other-agent
dependencies:
  - type: blocks
    target: is-01m8w5datw7tpmv1dm950v9t7g
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:38.237Z
updated_at: 2026-12-03T00:05:00.109Z
closed_at: 2026-12-03T00:05:00.107Z
close_reason: "Done in #6 (phase-2-chrome): the screencast camera writes frames with writeFileAtomicAsync from core/fsutil (84c9bb9); its unhandled-rejection path is tracked separately in vt-tyac."
resolution: null
duplicate_of: null
---
typescript-rules and filesystem-rules, Always Atomically Publish Files. src/backends/chrome/camera-screencast.ts:13,86 writes frames with writeFile from node:fs/promises, which the lint restriction misses because it lists only node:fs. Frames the render reads later are published output: use the atomic helper (or name the staging contract) before the lint rule covers every spelling. Owned by the Chrome agent.
