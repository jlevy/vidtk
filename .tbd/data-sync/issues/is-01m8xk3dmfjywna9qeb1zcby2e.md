---
type: is
id: is-01m8xk3dmfjywna9qeb1zcby2e
title: Wait for npm provenance to become visible after publish
kind: bug
status: closed
priority: 2
version: 3
delegate: codex@spud10
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-03T09:17:23.470Z
updated_at: 2026-12-03T09:39:52.768Z
started_at: 2026-12-03T09:17:44.049Z
closed_at: 2026-12-03T09:39:52.767Z
close_reason: "Merged #25 after independent Astra review, 34 focused tests and all 13 hosted checks. New releases wait for SLSA attestation availability while still verifying the signature, digest and source. No npm patch is needed."
resolution: null
duplicate_of: null
---
The first successful trusted publish 47069870886 served package bytes and latest before npm audit could fetch the attestation. Same-tag retry safely passed. Keep strict verification and wait within the existing poll bound before proceeding.
