---
type: is
id: is-01m8w5dtrb6d2gjv2d4rm38qpg
title: "Package: encapsulate with exports and check the packed file list"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dvghrp5fydnm7kgr44z3
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:10.090Z
updated_at: 2026-12-02T22:03:56.283Z
closed_at: 2026-12-02T22:03:56.283Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
pnpm-monorepo-patterns, Package Exports (encapsulation) and release-engineering-rules, Smoke-Test the Packaged Artifact (inspect package contents). package.json has no exports, so every dist module is importable as if it were API. Add exports limited to ./package.json (the bin still runs by path), and a check that the packed tarball holds exactly the expected files, the bin with its shebang, and nothing from tests or sources.
