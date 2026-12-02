---
type: is
id: is-01m8wdhrvcad9nbsxcrbk74pte
title: Terminal same-frames failed once on macOS (run 46965332474, frames 0-18, diff 247); find the cause
kind: bug
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T22:21:07.819Z
updated_at: 2026-12-02T22:21:07.819Z
---
Has not recurred. compare-frames now prints each failing frame's pixel count and box (2f13104), so a recurrence shows where it differs. Never rerun it away: find the mechanism.
