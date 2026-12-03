---
type: is
id: is-01m8wq7wpa04tjcybdx8fv6yjj
title: "#4 review Lows L5-L9, L12: double zoom-in, opaque fetches, inherited names, step numbers, $N rules, a stale pointer"
kind: task
status: closed
priority: 3
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
review: null
created_at: 2026-12-03T01:10:29.829Z
updated_at: 2026-12-03T01:10:59.760Z
closed_at: 2026-12-03T01:10:59.758Z
close_reason: fixed in b1a851d on phase-2-gui-core
resolution: null
duplicate_of: null
---
Lows from the independent review of #4 (phase-2-gui-core @ 721f1c0), fixed on that layer: L5 a zoom in while zoomed in eased out and cut, now a checkScenario problem; L6 an opaque fetch (status 0) was never logged and kept forever; L7 a reference to constructor or toString passed as a target or wait; L8 checkScenario numbered steps after the only filter, parseReference errors named no step, and a scenario with no step for the backend passed; L9 checkScenario and the page helper disagreed on which strings take $N and on $10; L12 camera.ts named src/backends/index.ts for registry.ts. L12's other pointers (transport.ts's driver, overlays.ts's stage page and verify, encoding.md's captions and hygiene checks) name code #6 adds, and resolve there.
