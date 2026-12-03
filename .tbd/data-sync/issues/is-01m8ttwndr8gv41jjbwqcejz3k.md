---
type: is
id: is-01m8ttwndr8gv41jjbwqcejz3k
title: Publish signed vidtk-cli 0.1.1 through GitHub OIDC
kind: task
status: in_progress
priority: 2
version: 8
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
updated_at: 2026-12-03T07:27:34.231Z
started_at: 2026-12-03T04:18:46.591Z
---
Stabilize vidtk, FDU, and Metabrowser. Rehearse v0.1.1 on the final candidate, then push the protected tag, compare rehearsal and tag artifacts, approve the npm environment as release operator, and verify npm latest, the signed SHA-512, a clean install, and the immutable GitHub Release.

## Notes

npm reserved vidtk-cli through an unapproved registration stage and confirmed trusted publishing for jlevy/vidtk release.yml in the npm environment. Tag v0.1.0 remains protected but its run 47043406543 was canceled before publication and its deployment allowance removed. PR #18 merged the preview and profile cleanup at 94d28cc. A macOS runner rejected a Chrome group signal; PR #21 corrects the runtime at a8793853 and prepares 0.1.1 at d3382984. The exact corrected local native example delivered a still and passed all ten checks, 295/295 frame changes, and zero macOS privacy requests; the real Chrome failure cleanup also passed. The final rehearsal run 47056158069 packed 251639 bytes with SHA-256 7c9531e5302abd5028b24ffb0a91e2943dd49d0792fd55bb2345b8ab758f9867. FDU #264 and Metabrowser #1040 verify the same a8793853 pin. Wait for final hosted validations, merge #21 and both downstream pins, compare the protected tag artifact, approve as operator, then verify npm provenance and immutable GitHub assets. The user requests a separate Astra technical review of outstanding UX-continuity and other PRs after the release is live.
