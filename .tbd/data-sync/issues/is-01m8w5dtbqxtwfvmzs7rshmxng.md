---
type: is
id: is-01m8w5dtbqxtwfvmzs7rshmxng
title: "Toolchain: TypeScript 5.9.3 to 6.0.3"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:09.686Z
updated_at: 2026-12-02T22:03:56.273Z
closed_at: 2026-12-02T22:03:56.273Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-rules tracks TypeScript ^6.0.3 (7.x not yet for shipped builds). package.json pins 5.9.3. 6.0.3 was published 2026-04-16, past the cool-off, and typescript-eslint 8.72.2 accepts <6.1.0. Upgrade, fix what tsc 6 reports, and confirm the gate.
