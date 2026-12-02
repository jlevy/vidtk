---
type: is
id: is-01m8whzs65jz6nyp1g0en07ntc
title: "Release: decide how a patch to an older line ships (tags publish only from main)"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T23:38:41.220Z
updated_at: 2026-12-02T23:38:41.220Z
---
Follow-up to vt-rbet. scripts/release.ts plan() refuses a v* tag whose commit is not on main (release-engineering-rules: the tag is on main), so a back-port such as 0.1.1 after 0.2.0 cannot come from a maintenance branch. distTag() already tags such a version release-<major>.<minor> when it does publish (as after a prerelease on main). Decide whether maintenance branches (protected, e.g. release/X.Y) may carry release tags; if so, widen plan() and the rulesets (vt-5ffz) together, with tests.
