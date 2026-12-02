---
type: is
id: is-01m8w5ess5faxrka9gh2eav9m9
title: "CLI core: error causes, stderr EPIPE, SIGINT, and stdout colours decided by stdout"
kind: task
status: closed
priority: 2
version: 6
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5etet5dq27ftjn8s2m1mb
  - type: blocks
    target: is-01m8w5ev0crn98qrzr8bexs2vd
  - type: blocks
    target: is-01m8w5exy5wg480nsrgwdr6p13
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:41.857Z
updated_at: 2026-12-02T22:03:56.391Z
closed_at: 2026-12-02T22:03:56.391Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-cli-tool-rules and error-handling-rules Principle 6. src/core/errors.ts:6-14 CliError takes no cause; src/cli/main.ts:82-88 handles only stdout EPIPE and nothing tests either stream closing; no SIGINT path; main.ts:70-78 reads only --color=X; src/cli/lib/output.ts:20-41 colours stdout results by stderr's TTY, so 'vidtk doctor | cat' can carry ANSI codes. Fix each with tests for closed stdout, closed stderr, and a nonzero exit that survives EPIPE.

## Notes

Also: help is not coloured; the guideline applies configureHelp styling once to every command (typescript-cli-tool-rules, Apply colored help globally).
