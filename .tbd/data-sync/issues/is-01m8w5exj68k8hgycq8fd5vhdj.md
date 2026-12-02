---
type: is
id: is-01m8w5exj68k8hgycq8fd5vhdj
title: One helper for a Git environment without GIT_*
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:45.732Z
updated_at: 2026-12-02T22:03:56.444Z
closed_at: 2026-12-02T22:03:56.444Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
general-testing-rules and ci-and-gates-rules, Scrub Ambient State: src/core/provenance.ts:44-49 and src/publish/git.ts:7-16 each copy the same GIT_* filter. Make it one helper in core and use it from both, and from the tests.
