---
type: is
id: is-01m8yz19jfd07cqvmjzq1w9cvj
title: Publish vidtk-cli 0.2.0 through GitHub OIDC
kind: task
status: in_progress
priority: 2
version: 4
delegate: codex@spud10
labels: []
dependencies:
  - type: blocks
    target: is-01m8yz19wczy6vx7q474deytrr
hold: null
hold_until: null
created_at: 2026-12-03T22:05:11.118Z
updated_at: 2026-12-03T22:22:24.434Z
started_at: 2026-12-03T22:05:11.892Z
---
Assemble release notes and pins, land the release-preparation PR, rehearse the exact main commit, confirm the protected tag package matches, approve deployment, and verify npm provenance, latest, the clean install, and the immutable GitHub Release.

## Notes

Release prep PR #27 merged after 13 passing checks. Exact main commit 72688b5cb98fc14688f24ca1690df0a61b5a66b9. Main CI is 47215843044 and credential-free rehearsal is 47215846811. Match artifacts before authorizing npm deployment.
