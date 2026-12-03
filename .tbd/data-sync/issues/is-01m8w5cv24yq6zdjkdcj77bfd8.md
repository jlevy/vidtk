---
type: is
id: is-01m8w5cv24yq6zdjkdcj77bfd8
title: Rename src/backends/index.ts to a descriptive name
kind: task
status: closed
priority: 2
version: 2
labels:
  - other-agent
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:37.634Z
updated_at: 2026-12-03T00:04:59.107Z
closed_at: 2026-12-03T00:04:59.105Z
close_reason: "Done in #6 (phase-2-chrome): src/backends/index.ts became src/backends/registry.ts (1c331dc)."
resolution: null
duplicate_of: null
---
typescript-rules, File Naming: avoid index.ts for source modules. The GUI backend registry is src/backends/index.ts (phase-2-chrome; phase-2-macos adds its entry). Name it for its purpose, e.g. backend-registry.ts. Owned by the Chrome and macOS agents while those branches move.
