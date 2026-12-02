---
type: is
id: is-01m8whxxmnhnd64gzq10f21mrn
title: "#1 review M5: receipt dirty flag sampled after the take changed the tree"
kind: bug
status: closed
priority: 2
version: 3
delegate: claude-code@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:40.241Z
updated_at: 2026-12-02T23:52:28.881Z
started_at: 2026-12-02T23:50:06.598Z
closed_at: 2026-12-02T23:52:28.881Z
close_reason: fixed in a494cb8 on phase-1-terminal-npm
resolution: null
duplicate_of: null
---
take.ts:65-129 sourceState after setup/steps/cast. Fix: sample once before setup.
