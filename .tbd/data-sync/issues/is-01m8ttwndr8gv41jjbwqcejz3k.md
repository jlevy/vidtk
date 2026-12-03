---
type: is
id: is-01m8ttwndr8gv41jjbwqcejz3k
title: Publish signed vidtk 0.1.0 through GitHub OIDC
kind: task
status: in_progress
priority: 2
version: 5
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
parent_id: is-01m8trw22x1fwxjsj8m94pesr2
child_order_hints:
  - is-01m8x0pzb95bntb4rvhp636362
  - is-01m8x0q467dzwkqhnv9931t3zs
hold: null
hold_until: null
created_at: 2026-12-02T07:35:47.383Z
updated_at: 2026-12-03T04:18:50.166Z
started_at: 2026-12-03T04:18:46.591Z
---
Require stabilized vidtk, FDU, and Metabrowser. Rehearse the final main commit, register the unused npm name with a separate unapproved staged bootstrap package, then create the trusted publisher for jlevy/vidtk release.yml in the npm environment. Push protected v0.1.0, compare tag and rehearsal artifacts, approve as release operator and verify npm latest, signed SHA-512, clean install and the immutable GitHub release.
