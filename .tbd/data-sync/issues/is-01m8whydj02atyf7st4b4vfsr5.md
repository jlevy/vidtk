---
type: is
id: is-01m8whydj02atyf7st4b4vfsr5
title: "#6 review H1: unhandled rejections in both cameras crash vidtk and skip cleanup"
kind: bug
status: closed
priority: 1
version: 4
delegate: codex-vidtk-stabilization
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
review: null
created_at: 2026-12-02T23:37:56.542Z
updated_at: 2026-12-03T02:26:35.978Z
started_at: 2026-12-03T00:58:08.142Z
closed_at: 2026-12-03T02:26:35.977Z
close_reason: Fixed in the reviewed vidtk stack merged at 06de66076af0fb2535713c83aea724dfb95ca279. The interruption, staged-retake, stepped-wait, and verifier coverage regressions passed, and both final PR workflows succeeded.
resolution: null
duplicate_of: null
---
camera-stepped.ts:87-101 timer; camera-screencast.ts:86 writes. Leaves Chrome and detached server running.

## Notes

Leak tests staged on origin branch handoff/h1-leak-tests at bc1666f (on top of handoff/fix6): tests/gui-take-failure.test.ts (stand-in session drives the real screencast camera, read-only frames dir; asserts camera EACCES recorded, no unhandled rejection, session closed once, scenario server gone) and a real-Chrome case in tests/gui-e2e.test.ts (asserts exit 1 with 'take failed', no stack trace, every Chrome pid with the take's profile gone, no vidtk-chrome-* profile left, no serve.mjs server left). Both FAIL on phase-2-chrome 04bcbfb and PASS with 03ee3a1's camera-screencast/camera-stepped hunks applied, so they belong wherever that camera fix lands. Logs: vidtk-work/scratch-fix/h1-e2e-prefix.log, h1-e2e-withfix.log.
