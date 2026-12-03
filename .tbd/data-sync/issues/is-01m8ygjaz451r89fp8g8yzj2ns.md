---
type: is
id: is-01m8ygjaz451r89fp8g8yzj2ns
title: Port presentation-event counting while preserving uncertain gaps
kind: task
status: open
priority: 2
version: 1
spec_path: docs/project/specs/active/plan-2026-12-03-calibration-stall-analysis.md
labels: []
dependencies: []
created_at: 2026-12-03T17:52:20.963Z
updated_at: 2026-12-03T17:52:20.963Z
---
Extract the short-hitch pacing calculation from #23 into a standalone change on current main. Verify synthetic bunched, paused, slow-cadence and long-gap cases plus the preserved real Metabrowser take. Preserve unexplained_gaps_ms, unconfirmed settling and incomplete pacing.
