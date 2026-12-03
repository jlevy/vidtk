---
type: is
id: is-01m8wrphypmqm02ny25x925fhf
title: GUI setup runs lack gui-demo's settle after each step (settleForSetup)
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-03T01:35:58.927Z
updated_at: 2026-12-03T01:35:58.927Z
---
Port gap found diagnosing Metabrowser's busy-state failures. gui-demo's settleForSetup (take.mjs:81-116, called at :424-429 in a setup run) waits for 4 quiet samples 250 ms apart with nothing busy and the lane idle, bounded at 120 s. vidtk has no settle after each step. Port: src/gui/take.ts after noteText(index,'after-wait'), before the hold, only when the camera is none; use driver.state().busy plus an optional scenario idle-probe URL (Metabrowser: /api/plugin/github/pulls-prefetch). Parity only: it does not by itself fix mb-qmjn (the #977 change line race) or mb-9d6b (guide module import); may fix the cores breathing. Evidence: metabrowser worktree attic/gr/.
