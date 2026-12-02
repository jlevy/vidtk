---
type: is
id: is-01m8ttwn2pffkx2t896k0jxwc7
title: "Adopt vidtk in fdu: replace packages/cli-animate with npx vidtk"
kind: task
status: in_progress
priority: 2
version: 3
delegate: claude-code@spud10
labels: []
dependencies: []
parent_id: is-01m8trw22x1fwxjsj8m94pesr2
hold: null
hold_until: null
created_at: 2026-12-02T07:35:47.029Z
updated_at: 2026-12-02T18:58:46.243Z
started_at: 2026-12-02T18:22:47.799Z
---

## Notes

Draft PR https://github.com/jlevy/fdu/pull/249 (head 29aab155). Verified with a tarball packed from phase-1-settings 32ad5e4: make demo-check, make demo (linux, watch) pass verify. Red CI only from npm ci 404 on vidtk@0.1.0. After release: npm install --package-lock-only --ignore-scripts, make supply-chain npm-audit demo-check, commit lock. Re-verify against the final stack before marking ready.
