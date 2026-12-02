---
type: is
id: is-01m8w5c9qz20g9vhv1bw76cfbx
title: "CI and release: no dependency cache on pull requests or release jobs"
kind: task
status: closed
priority: 2
version: 4
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dafmms3yp6r591fgkv7f
  - type: blocks
    target: is-01m8w5dvghrp5fydnm7kgr44z3
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:58:19.902Z
updated_at: 2026-12-02T22:03:56.147Z
closed_at: 2026-12-02T22:03:56.147Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
ci-and-gates-rules, Make Caches Performance-Only. setup-node auto-enables an npm cache because package.json sets packageManager (package.json:39); CI logs show 'Cache mode: write' and a save attempt on a pull_request run (run 46946194269, quality job). Release jobs (release.yml:37,88) restore it too, which the rule forbids for release artifacts. Set package-manager-cache: false on every setup-node, cache-mode: none on release.yml, and have check-workflows refuse anything else.
