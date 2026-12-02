---
type: is
id: is-01m8w5ewn5ejs7c8p9rg7vkaeh
title: "CLI parity: every registered command has a golden transcript or a stated e2e exemption"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:44.784Z
updated_at: 2026-12-02T22:03:56.425Z
closed_at: 2026-12-02T22:03:56.425Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
Deliberate improvement on golden-testing-guidelines (Metabrowser's CLI parity rule): a check lists program()'s commands and fails for any without a tryscript golden that runs it, unless the registry names the e2e test that covers it and why a golden cannot.
