---
type: is
id: is-01m8yz19wczy6vx7q474deytrr
title: Show a reproducible vidtk terminal demo in the README
kind: feature
status: in_progress
priority: 2
version: 3
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-03T22:05:11.435Z
updated_at: 2026-12-03T22:22:24.699Z
started_at: 2026-12-03T22:05:11.905Z
---
Show how to run the npm CLI, the YAML scenario and real command output, and a loop of the resulting capture beside its script in the README. Verify the inner and outer recordings with the released npm package.

## Notes

Scenarios are on local branch codex/vidtk-terminal-readme-demo at 6c7239d, based on the release commit. Four local E2E tests pass. The exact npm command sequence against the locally installed candidate completes all steps and matches 217/217 frame changes. Re-record against public npm, publish the complete immutable demo set, run the remote check, and land the README embed.
