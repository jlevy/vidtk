---
type: is
id: is-01m8wn3n1avgj8k8rqzg0xgjc2
title: Stabilize and verify vidtk main stack and downstream submodules
kind: task
status: in_progress
priority: 1
version: 4
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-03T00:33:13.769Z
updated_at: 2026-12-03T01:28:03.581Z
started_at: 2026-12-03T00:33:25.887Z
---

## Notes

User authorized coordinated stabilization, pushes and merges plus scratch on spud-ext1, then asked this session to own the work. Vidtk stack 7 contains #1 → #2 → #3 → #5 → #4 → #6 → #8 → #9. The first six published heads passed every hosted check. The #8 restack restored GitHub merge refs. Its macOS GUI job caught Homebrew ffmpeg without animated WebP. eb24af5 selects and verifies ffmpeg-full and awaits exact-head CI. Local terminal/embed E2E and 79 goldens passed at 56b391d. The prior native d488de9 passed 470 unit tests, 78 goldens, packed read-only zero-install, and real native window plus full tour. The native layer is being reconciled to eb24af5. FDU #249 e09d5d8b passed 21 applicable hosted checks plus a real 2676-frame FDU take at vidtk 03ee3a1 (37 expected and observed changes, zero missing/unexpected). Metabrowser stack 988 preserves #1014 hosting/60fps WebP choices and #1016 fixes locally in b24a4e6d7; real filming on the combined native candidate is in progress with an owner-only sparse image on the authorized scratch drive. Main and final downstream pins remain pending exact-head verification. The verified orphaned Chrome process from the earlier take was terminated.
