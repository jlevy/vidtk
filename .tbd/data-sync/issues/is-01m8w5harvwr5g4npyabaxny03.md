---
type: is
id: is-01m8w5harvwr5g4npyabaxny03
title: Decide the exit code for unexpected errors (guideline 1, vidtk 2) and pin it in a golden
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T20:01:04.793Z
updated_at: 2026-12-02T20:01:04.793Z
---
typescript-cli-tool-rules, Error Handling Architecture: unexpected errors exit 1 and validation errors 2. src/cli/main.ts:103-106 maps every non-CliError to 2 (usage or environment) because vidtk reserves 1 for a failed check. Following the guideline makes exit 1 ambiguous between a failed check and a crash; vidtk's choice files crashes under usage or environment. Neither is a strict improvement, so the default is the guideline; a distinct code for internal errors would keep both distinctions but changes the documented contract (README, skill). Needs the user's decision; pin the result in tests/golden/cli.tryscript.md.
