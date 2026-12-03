---
type: is
id: is-01m8wq7ydhf8gcykyeg56hdxzx
title: Terminal scenarios accept GUI-only settings, and main_thread_animations is accepted off the stepped camera
kind: task
status: open
priority: 3
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-03T01:10:31.593Z
updated_at: 2026-12-03T01:10:31.593Z
---
Independent review of #4, L11, deferred. The terminal scenario schema spreads SETTINGS_SHAPE (src/scenario/terminal.ts), so window.*, pointer.*, wait.*, hygiene.*, captions.*, and zoom.* load in a terminal scenario and do nothing. A camera setting that only the stepped camera reads, main_thread_animations, is accepted with any other camera. Fix: per-backend settings shapes, or a check that names a setting the backend ignores.
