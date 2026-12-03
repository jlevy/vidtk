---
type: is
id: is-01m8xk3dmfjywna9qeb1zcby2e
title: Wait for npm provenance to become visible after publish
kind: bug
status: in_progress
priority: 2
version: 2
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-03T09:17:23.470Z
updated_at: 2026-12-03T09:17:44.049Z
started_at: 2026-12-03T09:17:44.049Z
---
The first successful trusted publish 47069870886 served package bytes and latest before npm audit could fetch the attestation. Same-tag retry safely passed. Keep strict verification and wait within the existing poll bound before proceeding.
