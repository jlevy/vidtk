---
type: is
id: is-01m8wh4gce7j9my7ch9v8xr85x
title: verify's input check does not time coalesced pointer moves or wheel events
kind: bug
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:23:47.467Z
updated_at: 2026-12-02T23:23:47.467Z
---
Found by the macOS layer (vt-nkgo): wheel events reached the page with zero timestamps, so a scroll's latency read as 5.8 s, yet verify's input check passed because it does not time coalesced pointer moves or wheel events. The check should time them, or say it does not, in phase-2-chrome's verify.
