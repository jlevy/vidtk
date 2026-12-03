---
type: is
id: is-01m8xkzmzvad3xar4jh4pkj8eq
title: Make capture-calibration confidence reflect measured limits
kind: bug
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8xk3dasnm7ptr076t9vzp83
created_at: 2026-12-03T09:32:48.507Z
updated_at: 2026-12-03T09:32:48.507Z
---
Reviewed #19 ffb36e0 and #23 a809726. Accepted profile shifts of +100 ms still scored 100 and drift steady, while median delay went 23.4 to 123.4 ms. User output claims latency ±4 ms without applying camera delay, and committed profiles say stalls of 9 or 17 frames are reliable where the analyzer stops considering a gap at 150 ms. Separate observed timing from app latency, include systematic offsets in drift, and only advertise supported stall ranges. Validate with synthetic offset and long-gap fixtures plus idle/busy macOS and Linux profile runs.
