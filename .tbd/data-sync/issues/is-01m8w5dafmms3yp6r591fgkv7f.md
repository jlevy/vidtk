---
type: is
id: is-01m8w5dafmms3yp6r591fgkv7f
title: "check-workflows: fail on zero workflows or jobs, and check credentials, permissions, caches, and reusable calls"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:53.427Z
updated_at: 2026-12-02T19:58:53.427Z
---
ci-and-gates-rules, Prevent Gates From Passing Without Running Their Checks and Minimize Workflow Permissions. scripts/check-workflows.ts:65-78 passes with zero workflow files, skips reusable-workflow jobs without following them (:44), and does not check persist-credentials, workflow-scope id-token/contents:write, setup-node caching, or the CI concurrency namespace. Add each rule with a negative test.
