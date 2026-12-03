---
type: is
id: is-01m8wn3n1avgj8k8rqzg0xgjc2
title: Stabilize and verify vidtk main stack and downstream submodules
kind: task
status: in_progress
priority: 1
version: 7
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
child_order_hints:
  - is-01m8wwrvqh7vj621ppvh3yy4e0
hold: null
hold_until: null
created_at: 2026-12-03T00:33:13.769Z
updated_at: 2026-12-03T02:47:08.784Z
started_at: 2026-12-03T00:33:25.887Z
---

## Notes

The user authorized full stabilization and dependent merges without creating a release. Vidtk stack 7 (#1, #2, #3, #5, #4, #6, #8, #9) merged into main 06de66076af0fb2535713c83aea724dfb95ca279, whose tree exactly matches shared pin 1f02fa6216bed363e2c84a5cc90a3e5e21933545. Final PR gates 47016403128 and 47016796020 passed all 12 and 13 jobs. FDU #249 merged at 09b11a6fef61079542c4c804ace815b04920056f; its committed gitlink matches 1f02fa6, CI 47017065651 passed 21 applicable jobs, and its clean-tree real recording has 34/34 frame changes. Monitoring main workflows 47019446176 and 47019575404. Metabrowser #1016 clean candidate 1cfb33a5 uses the same pin. Its integrated native take recorded all 16 steps with zero visible busy states over 25.4 seconds, after relocation to the private APFS scratch volume. Full movie verification, its local pre-push test, guided review, and the five-layer stack 988 merge remain pending. No release was cut.
