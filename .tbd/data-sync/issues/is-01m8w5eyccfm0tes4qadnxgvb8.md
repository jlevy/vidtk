---
type: is
id: is-01m8w5eyccfm0tes4qadnxgvb8
title: Route YAML call sites through the shared module
kind: task
status: open
priority: 2
version: 2
labels:
  - other-agent
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:46.571Z
updated_at: 2026-12-02T21:52:29.896Z
---
typescript-yaml-handling-rules: switch envelope.ts, settings.ts, and publish/declaration.ts to src/core/yaml.ts. The files belong to the GUI-core and publish agents until their branches settle.

## Notes

PR #8 routes every YAML read in repo-setup through src/core/yaml.ts (src/cli/lib/settings.ts, src/scenario/terminal.ts, src/core/settings.ts --set values), and ESLint refuses the yaml parsers elsewhere in src/. Left: the GUI line's src/scenario/envelope.ts, routed when the GUI line merges into repo-setup.
