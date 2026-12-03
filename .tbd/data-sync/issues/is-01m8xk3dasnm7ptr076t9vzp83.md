---
type: is
id: is-01m8xk3dasnm7ptr076t9vzp83
title: Review and stabilize open vidtk PRs after 0.1.2
kind: task
status: closed
priority: 2
version: 8
delegate: codex@spud10
labels: []
dependencies: []
child_order_hints:
  - is-01m8xkt0yt2q0221yp4dnsmwhd
  - is-01m8xkzmzvad3xar4jh4pkj8eq
  - is-01m8xkzn8sh77x1wbnd3ycrca6
  - is-01m8xkznhc3fqmywpgs63km83f
hold: null
hold_until: null
review: null
created_at: 2026-12-03T09:17:23.160Z
updated_at: 2026-12-03T10:17:59.596Z
started_at: 2026-12-03T09:17:44.039Z
closed_at: 2026-12-03T10:17:59.595Z
close_reason: "Current main 3d14430 matches the reviewed merge tree. All 13 hosted main checks and all five credential-free release rehearsal jobs passed, including both platforms. Publication jobs skipped on rehearsal. Only #19, #22, and #23 remain open by design with tracked follow-ups and published dispositions."
resolution: null
duplicate_of: null
---
Review current heads of #11, #13–#16, #19, #22 and #23 with independent Astra review. Stage UX measurements, salvage useful draft coverage, verify CI and check downstream compatibility before landing.

## Notes

Astra reviewed all eight original open PRs at pinned heads. Superseded drafts #13/#14/#15 closed. #25 merged at 0e4ea04 to wait for public npm provenance. #11 and #16 each passed 13 hosted checks and merged atomically at 3d14430, matching reviewed tree 4a87e7e. Phase A had 580 local unit, 81 golden, four terminal/browser and four Chrome E2E tests passing, and decoded 261 frames across 16 steps from the real Metabrowser recording. Pacing was incomplete in three steps. Calibration #19 and #23 remain open for tracked timing, file-safety and validation work. #22 remains open through its eligible action date. Main CI 47080965032 and no-publish rehearsal 47081047845 are in progress.
