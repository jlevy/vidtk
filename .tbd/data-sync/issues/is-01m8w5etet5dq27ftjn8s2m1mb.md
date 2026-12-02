---
type: is
id: is-01m8w5etet5dq27ftjn8s2m1mb
title: "CLI entry: a bootstrap that enables the compile cache, measured"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:42.552Z
updated_at: 2026-12-02T19:59:42.552Z
---
typescript-cli-tool-rules, Entry Point Architecture: a CJS bootstrap enables node:module enableCompileCache() before the ESM graph loads. bin points straight at dist/src/cli/main.js. Add the bootstrap, measure --version and --help startup before and after on this Mac and CI, and record the numbers beside it.
