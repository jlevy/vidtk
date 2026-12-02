---
type: is
id: is-01m8w5e6c2vp55pwrgbdcmtskq
title: "Commit conventions: Conventional Commits with the agentic types, checked on each PR's own commits"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:21.985Z
updated_at: 2026-12-02T22:03:56.326Z
closed_at: 2026-12-02T22:03:56.326Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
commit-conventions. The stack's commits use plain imperative subjects (git log origin/main..origin/phase-2-macos). Document the convention in AGENTS.md and docs/development.md, add a commit-msg hook, and check the commits in a pull request's own range in CI. Existing commits are not rewritten.
