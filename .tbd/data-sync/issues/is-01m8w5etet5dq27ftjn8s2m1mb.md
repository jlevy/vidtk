---
type: is
id: is-01m8w5etet5dq27ftjn8s2m1mb
title: "CLI entry: a bootstrap that enables the compile cache, measured"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:42.552Z
updated_at: 2026-12-02T22:03:56.402Z
closed_at: 2026-12-02T22:03:56.402Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-cli-tool-rules, Entry Point Architecture: a CJS bootstrap enables node:module enableCompileCache() before the ESM graph loads. bin points straight at dist/src/cli/main.js. Add the bootstrap, measure --version and --help startup before and after on this Mac and CI, and record the numbers beside it.
