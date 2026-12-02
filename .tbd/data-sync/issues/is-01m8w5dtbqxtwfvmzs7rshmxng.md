---
type: is
id: is-01m8w5dtbqxtwfvmzs7rshmxng
title: "Toolchain: TypeScript 5.9.3 to 6.0.3"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:09.686Z
updated_at: 2026-12-02T19:59:09.686Z
---
typescript-rules tracks TypeScript ^6.0.3 (7.x not yet for shipped builds). package.json pins 5.9.3. 6.0.3 was published 2026-04-16, past the cool-off, and typescript-eslint 8.72.2 accepts <6.1.0. Upgrade, fix what tsc 6 reports, and confirm the gate.
