---
type: is
id: is-01m8w5f9c53x1edmtvjjt0aeqn
title: "User: protect main and v* tags with rulesets"
kind: task
status: in_progress
priority: 2
version: 2
delegate: codex-vidtk-stabilization
labels:
  - user
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
hold: null
hold_until: null
created_at: 2026-12-02T19:59:57.828Z
updated_at: 2026-12-03T04:23:29.798Z
started_at: 2026-12-03T04:23:29.797Z
---
release-engineering-rules, Resolve One Immutable Release Identity. main is unprotected (branch protection 404, no rulesets). Add a ruleset that blocks force pushes and deletion on main, and one that restricts creating, moving, or deleting v* tags to the maintainer.
