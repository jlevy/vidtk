---
type: is
id: is-01m8ttwndr8gv41jjbwqcejz3k
title: Publish signed vidtk-cli 0.1.1 through GitHub OIDC
kind: task
status: in_progress
priority: 2
version: 7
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
updated_at: 2026-12-03T06:38:53.529Z
started_at: 2026-12-03T04:18:46.591Z
---
Stabilize vidtk, FDU, and Metabrowser. Rehearse v0.1.1 on the final candidate, then push the protected tag, compare rehearsal and tag artifacts, approve the npm environment as release operator, and verify npm latest, the signed SHA-512, a clean install, and the immutable GitHub Release.

## Notes

npm reserved vidtk-cli through an unapproved stage and confirmed the GitHub trusted publisher for jlevy/vidtk release.yml in environment npm. The original protected v0.1.0 run 47043406543 was canceled before deployment and its tag allowance was removed. Vidtk PR #18 final runtime head c92aa412 repairs local preview request validation and Chrome temporary profile cleanup. FDU #261 head 16ed7ece and Metabrowser #1038 head e3538bc1 verify that shared pin. Release PR #21 at b0b1322 prepares v0.1.1. Current rehearsal 47050071050 freezes a 251741-byte tarball, SHA-256 fb65e6222d16e340866af33ab27d5b0dfde78423567ecf853aa7521ae2715389. The final candidate locally passed all eight terminal and browser e2e tests, 45 focused tests, and a fresh installed package check. Await exact hosted CI and downstream mains. Then tag, compare, approve, verify npm provenance and immutable GitHub assets. After the basic release is live, the user wants an Astra-led technical review of the outstanding measurement and other PRs.
