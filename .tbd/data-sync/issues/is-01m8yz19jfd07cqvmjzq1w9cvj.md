---
type: is
id: is-01m8yz19jfd07cqvmjzq1w9cvj
title: Publish vidtk-cli 0.2.0 through GitHub OIDC
kind: task
status: closed
priority: 2
version: 6
delegate: codex@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01m8yz19wczy6vx7q474deytrr
hold: null
hold_until: null
review: null
created_at: 2026-12-03T22:05:11.118Z
updated_at: 2026-12-03T23:11:14.507Z
started_at: 2026-12-03T22:05:11.892Z
closed_at: 2026-12-03T23:11:14.506Z
close_reason: null
resolution: null
duplicate_of: null
---
Assemble release notes and pins, land the release-preparation PR, rehearse the exact main commit, confirm the protected tag package matches, approve deployment, and verify npm provenance, latest, the clean install, and the immutable GitHub Release.

## Notes

Published vidtk-cli@0.2.0 to npm latest with verified SLSA provenance and registry signatures. Immutable GitHub release https://github.com/jlevy/vidtk/releases/tag/v0.2.0 via run https://github.com/jlevy/vidtk/actions/runs/47220606988. Exact commit 72688b5cb98fc14688f24ca1690df0a61b5a66b9. Rehearsal, tag build, npm, and the published GitHub archive share integrity and SHA-256. Main CI 13/13 and Linux/macOS release checks passed.
