---
type: is
id: is-01m8wp0w624jjkak5n510pacxt
title: "#5 review Lows L2-L5: aspect bounds, CRF advice, guide values test, render limits"
kind: task
status: closed
priority: 3
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
review: null
created_at: 2026-12-03T00:49:11.361Z
updated_at: 2026-12-03T00:50:52.236Z
closed_at: 2026-12-03T00:50:52.235Z
close_reason: fixed in ad02df7 on phase-3-channels
resolution: null
duplicate_of: null
---
Lows from the independent review of #5 (phase-3-channels @ aca87ba), all fixed on that layer: L2 the x and linkedin narrow aspect bounds were rounded inward, so the exact limit warned; L3 the over-budget advice said to lower video.web.crf and video.webm.crf, which makes a file larger; L4 the channels test claimed guides never restate a value while x.md gave the scale and rate in prose; L5 render applied a channel's limits but never checked them.
