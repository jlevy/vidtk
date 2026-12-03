---
type: is
id: is-01m8wn3n1avgj8k8rqzg0xgjc2
title: Stabilize and verify vidtk main stack and downstream submodules
kind: task
status: in_progress
priority: 1
version: 5
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-03T00:33:13.769Z
updated_at: 2026-12-03T02:02:42.551Z
started_at: 2026-12-03T00:33:25.887Z
---

## Notes

User authorized full stabilization and stack/dependent merges without a release. Vidtk stack 7: #1, #2, #3, #5, #4, #6, #8, #9. The first six exact heads are green. #8 7af81f7 passed all 12 hosted jobs (47014033195); successor 1aa664d adds a protected-tag publishing guard, verified stationary WebKit pointer replays, and bounded Chrome frame writes (47016403128 in progress). #9 ecaf8bc passed both real CLI signal tests and all focused native checks, but hosted 47014218177 identified 87 sent and 88 trusted native mousemoves. The stationary replay change checks the coordinates rather than permitting surplus movement. Bounded native frame writes are being tested for the forward restack. FDU #249 51aaefa8 provisionally pins ecaf8bc, passed the local real recording and all 38 frame changes, and is running final hosted Mac CI (47015403662). Metabrowser #1016 local 13ff6e42 also pins ecaf8bc; its synthetic merge with main fd1beafda was conflict-free. A native integrated take resolves both original guide/changed-files stalls, with the landing row undergoing an off-camera rehearsal on the recording server to eliminate the remaining refresh. No releases or tags. Main, final same-pin downstream verification, and merges are pending.
