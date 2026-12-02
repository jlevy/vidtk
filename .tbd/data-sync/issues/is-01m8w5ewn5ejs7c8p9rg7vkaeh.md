---
type: is
id: is-01m8w5ewn5ejs7c8p9rg7vkaeh
title: "CLI parity: every registered command has a golden transcript or a stated e2e exemption"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:44.784Z
updated_at: 2026-12-02T19:59:44.784Z
---
Deliberate improvement on golden-testing-guidelines (Metabrowser's CLI parity rule): a check lists program()'s commands and fails for any without a tryscript golden that runs it, unless the registry names the e2e test that covers it and why a golden cannot.
