---
type: is
id: is-01m8ttwn2pffkx2t896k0jxwc7
title: "Adopt vidtk in fdu: replace packages/cli-animate with npx vidtk"
kind: task
status: in_progress
priority: 2
version: 4
delegate: claude-code@spud10
labels: []
dependencies: []
parent_id: is-01m8trw22x1fwxjsj8m94pesr2
hold: null
hold_until: null
created_at: 2026-12-02T07:35:47.029Z
updated_at: 2026-12-02T19:37:40.286Z
started_at: 2026-12-02T18:22:47.799Z
---

## Notes

Draft PR https://github.com/jlevy/fdu/pull/249, head 952092c2: vendors vidtk at vendor/vidtk pinned 32ad5e4 (file: dependency, install-links), every CI job green (21 pass). Bead fdu-zt2x switches to npm and drops the submodule. Real runs through the vendored build: linux README demo (490 change frames verified), watch (58), build-tree (98); make demo-check. Maintainer decides: the vendored firstParty rule; README GIF replacement; vhs-realtime.tape home. Repin to vidtk main after the stack merges.
