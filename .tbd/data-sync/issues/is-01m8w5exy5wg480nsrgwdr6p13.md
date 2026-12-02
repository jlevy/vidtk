---
type: is
id: is-01m8w5exy5wg480nsrgwdr6p13
title: "Error messages: keep the cause and name one remedy at every catch-and-replace"
kind: task
status: open
priority: 2
version: 1
labels:
  - other-agent
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:46.116Z
updated_at: 2026-12-02T19:59:46.116Z
---
error-handling-rules, Anti-Pattern 9: a bare catch that throws a new CliError drops why it failed. src/scenario/envelope.ts:56 (gui-core), src/cli/lib/settings.ts:104 and src/scenario/terminal.ts:117 (phase-1 code the GUI and publish branches change), src/publish/files.ts:53,67, gh.ts:133, publish.ts:156 (publish). Use CliError's cause and add the remedy once the owning agents finish.
