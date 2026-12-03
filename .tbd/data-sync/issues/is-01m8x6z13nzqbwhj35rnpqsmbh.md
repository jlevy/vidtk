---
type: is
id: is-01m8x6z13nzqbwhj35rnpqsmbh
title: "Measure: count a screencast hitch by the total display gap"
kind: task
status: in_progress
priority: 2
version: 2
delegate: claude-code@spud10
labels: []
dependencies: []
parent_id: is-01m8x024gm5hv2twbv47kx5fac
hold: null
hold_until: null
created_at: 2026-12-03T05:45:16.660Z
updated_at: 2026-12-03T07:17:59.443Z
started_at: 2026-12-03T07:17:59.442Z
---
Per-gap rounding over-counts a screencast hitch by one frame in about 9 of 17 instances, because the blocked frame is presented late and bunched with the next. Measuring the total gap from the frame before to the frame after, minus two intervals, gave N exactly in six runs (calibration's camera_measured). Fix in src/measure/analyse.ts pacing, with fixtures.
