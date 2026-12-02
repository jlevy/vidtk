---
type: is
id: is-01m8wjq34jar493ke4v5pzdbw2
title: "#1 review Lows L7-L12: receipt paths, stage server, compare-frames, docs, scale, asciinema check"
kind: task
status: closed
priority: 3
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T23:51:25.071Z
updated_at: 2026-12-02T23:52:29.238Z
closed_at: 2026-12-02T23:52:29.236Z
close_reason: fixed in 69e4906 on phase-1-terminal-npm
resolution: null
duplicate_of: null
---
Small Lows from the independent review of #1 (phase-1-terminal-npm), fixed on that layer: L7 receiptRelative climbing to the root names the machine; L8 decodeURIComponent URIError crashes serve, and no Host check; L9 compare-frames passes with 0 frames when ffmpeg fails; L10 SKILL deliver example lacks -o, env vs PATH, stale same-frames.test.ts and record references; L11 fractional --scale gives an odd width; L12 asciinema regex matches 2.3.0.
