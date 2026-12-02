---
type: is
id: is-01m8w5fn1wkvhff7hjwvcea2vt
title: "Prettier: format stage/ HTML, or record why it is excluded"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T20:00:09.787Z
updated_at: 2026-12-02T20:00:09.787Z
---
typescript-lint-format-rules floor 1: everything auto-formattable is auto-formatted. .prettierignore:11 excludes stage/ (the replay and GUI stage pages) with no stated reason. Format them, after confirming the same-frames check still passes, or record the reason beside the ignore entry.
