---
type: is
id: is-01m8w5ccp5vwczvxytw19ez3kq
title: "One gate entry point in two modes: npm run fix and npm run verify"
kind: task
status: closed
priority: 2
version: 5
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dbwf3kj3y4dqecdz1gza
  - type: blocks
    target: is-01m8w5dvghrp5fydnm7kgr44z3
  - type: blocks
    target: is-01m8w5e71stvybcpjt7q0cbhbb
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:22.909Z
updated_at: 2026-12-02T22:03:56.192Z
closed_at: 2026-12-02T22:03:56.192Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
ci-and-gates-rules, Use One Quality Command in Fix and Verify Modes. AGENTS.md:11-20 lists five commands as the handoff gate and there is no fix-mode entry. Add 'fix' (format, flowmark, lint --fix) and 'verify' (ci:quality, package age, coverage, goldens, packed-artifact check); AGENTS.md names npm run verify as the handoff gate, and check-workflows asserts CI runs every part of verify.
