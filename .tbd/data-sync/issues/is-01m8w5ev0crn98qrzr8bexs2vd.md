---
type: is
id: is-01m8w5ev0crn98qrzr8bexs2vd
title: "CLI: BaseCommand with context, output, execute (cause chains), and checkDryRun"
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5evv0jz90fafmtseqer03
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:43.111Z
updated_at: 2026-12-02T19:59:43.964Z
---
typescript-cli-tool-rules, BaseCommand Pattern. Commands call context(command) (src/cli/lib/context.ts:13-22) and handle errors only at the top level, without cause chains or a shared dry-run path. Add src/cli/lib/base-command.ts and move each command's action into a handler. Touches every command file, so it waits for the stack's command set to settle.
