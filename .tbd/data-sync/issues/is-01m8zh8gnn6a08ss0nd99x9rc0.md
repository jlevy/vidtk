---
type: is
id: is-01m8zh8gnn6a08ss0nd99x9rc0
title: Use one self-recording scenario for the vidtk README demo
kind: task
status: closed
priority: 2
version: 4
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-04T03:23:42.132Z
updated_at: 2026-12-04T03:40:24.612Z
started_at: 2026-12-04T03:23:42.527Z
closed_at: 2026-12-04T03:40:24.611Z
close_reason: null
resolution: null
duplicate_of: null
---
Have the actual recorded YAML print and record itself once. Verify the outer and inner recordings use the same scenario and have separate output.

## Notes

Merged as https://github.com/jlevy/vidtk/pull/30 at b83c50ded92fe115ed4e8a60cfb426611823ca99. Both terminal captures print the same exact versioned YAML, and only the outer pass creates a replay. Both masters passed frame verification, and all five hosted demo assets match the declaration. Local verify, E2E, and all 13 hosted PR checks passed.
