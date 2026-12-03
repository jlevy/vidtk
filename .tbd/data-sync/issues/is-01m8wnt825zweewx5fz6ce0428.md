---
type: is
id: is-01m8wnt825zweewx5fz6ce0428
title: "prepare refuses GUI deliveries: publish/files.ts accepts only vidtk.render receipts, GUI make writes vidtk.gui-render"
kind: bug
status: in_progress
priority: 1
version: 3
delegate: codex@spud10
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
hold: null
hold_until: null
created_at: 2026-12-03T00:45:34.147Z
updated_at: 2026-12-03T05:35:40.408Z
started_at: 2026-12-03T05:35:40.407Z
---
Found filming Metabrowser quick-macos-frame: make demo-prepare fails with 'has a receipt vidtk did not write'. src/publish/files.ts:40 accepts kind vidtk.render only; GUI make writes vidtk.gui-render for all four deliveries. Fix at #6 (where gui-render enters): accept both kinds, with a test that prepares a GUI take's deliveries.

## Notes

Fix staged on origin branch handoff/fix6 at 44904c7 (commit 8921b7a: DELIVERY_RECEIPT_KINDS in src/core/receipts.ts, built on Codex's 03ee3a1 z.enum in publish/files.ts; sets test prepares GUI-render receipts and fails without the fix; GUI e2e runs vidtk prepare on the real tour deliveries). Not yet on phase-2-chrome: waiting on who drives #6/#8.
