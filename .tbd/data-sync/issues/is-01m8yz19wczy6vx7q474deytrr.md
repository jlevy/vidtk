---
type: is
id: is-01m8yz19wczy6vx7q474deytrr
title: Show a reproducible vidtk terminal demo in the README
kind: feature
status: closed
priority: 2
version: 5
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-03T22:05:11.435Z
updated_at: 2026-12-04T00:00:12.037Z
started_at: 2026-12-03T22:05:11.905Z
closed_at: 2026-12-04T00:00:12.036Z
close_reason: null
resolution: null
duplicate_of: null
---
Show how to run the npm CLI, the YAML scenario and real command output, and a loop of the resulting capture beside its script in the README. Verify the inner and outer recordings with the released npm package.

## Notes

Delivered in https://github.com/jlevy/vidtk/pull/28 and merged on main at 5633f3417b95164fb4c3618430c0687035870c9d. Demo release https://github.com/jlevy/vidtk/releases/tag/demo-terminal-1. Recorded a fresh install from npm, confirmed all four commands exit zero, verified 277 outer and 29 inner frame changes, and checked all hosted assets by size and hash. Local verify and 13 hosted checks passed.
