---
type: is
id: is-01m8w5cvnd7eem9h7a0s0fqjpg
title: "Chrome screencast camera: publish frames through a named write, not node:fs/promises writeFile"
kind: task
status: open
priority: 2
version: 2
labels:
  - other-agent
dependencies:
  - type: blocks
    target: is-01m8w5datw7tpmv1dm950v9t7g
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:38.237Z
updated_at: 2026-12-02T19:58:53.787Z
---
typescript-rules and filesystem-rules, Always Atomically Publish Files. src/backends/chrome/camera-screencast.ts:13,86 writes frames with writeFile from node:fs/promises, which the lint restriction misses because it lists only node:fs. Frames the render reads later are published output: use the atomic helper (or name the staging contract) before the lint rule covers every spelling. Owned by the Chrome agent.
