---
type: is
id: is-01m8w5e7qsz0qkmk5vdk75h2t4
title: "Supply chain: record first-party exemptions with publisher identity, and harden the age gate"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:23.384Z
updated_at: 2026-12-02T22:03:57.416Z
closed_at: 2026-12-02T22:03:57.415Z
close_reason: "Age gate hardened in PR #8 (tiebreak sort, empty lockfile and stale exemption refused), green at 0757b98; the exemption record itself waits for the maintainer's approval, tracked as vt-j129."
resolution: null
duplicate_of: null
---
supply-chain-hardening, First-Party Packages: record the approval, registry, publisher identity, and exact names before configuring an exemption. SUPPLY-CHAIN-SECURITY.md:18-22 names tryscript without its npm publisher or the approval. Record them (and flowmark-rs on PyPI once approved). scripts/check-package-age.ts: fail on an empty lockfile set, parse the lock and policy with zod, add a version tiebreak to the sort (:39).
