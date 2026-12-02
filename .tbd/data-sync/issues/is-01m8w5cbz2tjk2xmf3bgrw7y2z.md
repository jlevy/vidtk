---
type: is
id: is-01m8w5cbz2tjk2xmf3bgrw7y2z
title: "Gates: move zero-install, same-frames, and asciinema install from bash into tested TypeScript"
kind: task
status: closed
priority: 2
version: 4
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5ccp5vwczvxytw19ez3kq
  - type: blocks
    target: is-01m8w5dvghrp5fydnm7kgr44z3
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:22.175Z
updated_at: 2026-12-02T22:03:56.180Z
closed_at: 2026-12-02T22:03:56.180Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
ci-and-gates-rules, Keep Shell at the Invocation Boundary. scripts/ci/zero-install.sh, same-frames.sh, and install-asciinema.sh hold the gate's decisions (file checks, listing comparison, platform mapping, digest check). Port them to scripts/*.ts with positive and negative tests; CI and local runs call the same npm scripts.
