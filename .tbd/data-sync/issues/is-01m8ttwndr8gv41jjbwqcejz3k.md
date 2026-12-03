---
type: is
id: is-01m8ttwndr8gv41jjbwqcejz3k
title: Publish signed vidtk-cli 0.1.1 through GitHub OIDC
kind: task
status: in_progress
priority: 2
version: 6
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
updated_at: 2026-12-03T06:04:28.118Z
started_at: 2026-12-03T04:18:46.591Z
---
Stabilize vidtk, FDU, and Metabrowser. Rehearse v0.1.1 on the final candidate, then push the protected tag, compare rehearsal and tag artifacts, approve the npm environment as release operator, and verify npm latest, the signed SHA-512, a clean install, and the immutable GitHub Release.

## Notes

npm reserved vidtk-cli through an unapproved stage and confirmed the GitHub trusted publisher for jlevy/vidtk release.yml in environment npm. The original protected v0.1.0 run was canceled before deployment after a missing GUI preview request guard was found. Its tag remains intact and was removed from the npm environment allowlist. PR #18 contains the defensive fix at 7204d47. Draft release PR #21 at 5164ec1 uses 0.1.1. Rehearsal run 47045606278 froze SHA-256 1dec63aa8a5ace656edf81e7da343875196d8af548370eb6a31c056bdd150aae, with 251421 bytes. FDU and Metabrowser are verifying the same defensive submodule commit before the first public release.
