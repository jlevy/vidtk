---
type: is
id: is-01m8w5dvghrp5fydnm7kgr44z3
title: "Release workflow: plan, explicit-commit rehearsal, full gate, packaged validation, manifest, registry state, verification"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dvw01p776ahrk44cvt36
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:10.864Z
updated_at: 2026-12-02T22:03:56.302Z
closed_at: 2026-12-02T22:03:56.302Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
release-engineering-rules state machine and checklist. release.yml:10-13 rehearses whatever ref is selected and never checks the tag is on main; :52-65 skips e2e and validates the source tree, not the tarball; there is no artifact manifest or digest; :94 and :115 cannot tell absent, identical, and conflicting registry state; nothing verifies the published package; concurrency lacks queue: max. Put plan, manifest, registry-state, and verification logic in tested TypeScript programs; run the zero-install validation on the exact tarball on Linux and macOS.
