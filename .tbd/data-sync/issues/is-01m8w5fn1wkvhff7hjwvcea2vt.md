---
type: is
id: is-01m8w5fn1wkvhff7hjwvcea2vt
title: "Prettier: format stage/ HTML, or record why it is excluded"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T20:00:09.787Z
updated_at: 2026-12-02T22:03:56.457Z
closed_at: 2026-12-02T22:03:56.457Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-lint-format-rules floor 1: everything auto-formattable is auto-formatted. .prettierignore:11 excludes stage/ (the replay and GUI stage pages) with no stated reason. Format them, after confirming the same-frames check still passes, or record the reason beside the ignore entry.
