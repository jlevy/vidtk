---
type: is
id: is-01m8w5ex5qakgqnqdywtym4tjn
title: "YAML: one module with the stringify options and merge-conflict detection"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5eyccfm0tes4qadnxgvb8
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:45.334Z
updated_at: 2026-12-02T22:03:56.433Z
closed_at: 2026-12-02T22:03:56.433Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-yaml-handling-rules, Centralize Serialization and Handle Merge Conflicts. YAML is parsed in src/core/settings.ts, src/scenario/envelope.ts, and src/cli/lib/settings.ts, and written in src/publish/declaration.ts:12, each with its own options and none checking conflict markers. Add src/core/yaml.ts and route the call sites through it once their owners finish.
