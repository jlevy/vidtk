---
type: is
id: is-01m8w5evv0jz90fafmtseqer03
title: "CLI: report every external program vidtk runs at --verbose, and add --debug"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:43.964Z
updated_at: 2026-12-02T19:59:43.964Z
---
typescript-cli-tool-rules, Sub-Command Logging for Testability. vidtk runs asciinema, ffmpeg, Chrome, git, and gh without reporting the command lines. Give the engine an onCommand callback (the engine stays silent), print commands at --verbose and --debug, and pin one in a golden.
