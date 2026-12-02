---
type: is
id: is-01m8w5dbwf3kj3y4dqecdz1gza
title: "Hooks: lefthook pre-commit auto-fix and pre-push verify, through a GIT_* scrubbing wrapper"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5e6c2vp55pwrgbdcmtskq
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:54.862Z
updated_at: 2026-12-02T22:03:56.261Z
closed_at: 2026-12-02T22:03:56.261Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-lint-format-rules floor 6 and ci-and-gates-rules, Use Hooks for Local Feedback. The repository has no hooks. Add lefthook (pinned past the cool-off), sequential pre-commit fixers with stage_fixed, pre-push npm run verify through a wrapper that drops GIT_*, and npm run hooks:install (lifecycle scripts stay off).
