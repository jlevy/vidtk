---
type: is
id: is-01m8w5bw3mbjz4gbny9g9jdnxz
title: "CI: give validation runs a fixed concurrency namespace keyed by PR number"
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dafmms3yp6r591fgkv7f
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:05.938Z
updated_at: 2026-12-02T19:58:53.427Z
---
ci-and-gates-rules, Cancel Superseded Pull-Request Runs: the group uses ${{ github.workflow }} (.github/workflows/ci.yml:13-15), a display name that can collide. Use ci-yml-validation-pr-<n> for pull_request and ci-yml-validation-run-<run_id> otherwise, with the same predicate for cancel-in-progress. Enforced by check-workflows.
