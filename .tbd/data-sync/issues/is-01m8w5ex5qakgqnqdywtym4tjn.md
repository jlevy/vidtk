---
type: is
id: is-01m8w5ex5qakgqnqdywtym4tjn
title: "YAML: one module with the stringify options and merge-conflict detection"
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5eyccfm0tes4qadnxgvb8
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:45.334Z
updated_at: 2026-12-02T19:59:46.571Z
---
typescript-yaml-handling-rules, Centralize Serialization and Handle Merge Conflicts. YAML is parsed in src/core/settings.ts, src/scenario/envelope.ts, and src/cli/lib/settings.ts, and written in src/publish/declaration.ts:12, each with its own options and none checking conflict markers. Add src/core/yaml.ts and route the call sites through it once their owners finish.
