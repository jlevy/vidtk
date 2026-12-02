---
type: is
id: is-01m8w5evv0jz90fafmtseqer03
title: "CLI: report every external program vidtk runs at --verbose, and add --debug"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:43.964Z
updated_at: 2026-12-02T22:03:56.413Z
closed_at: 2026-12-02T22:03:56.413Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
typescript-cli-tool-rules, Sub-Command Logging for Testability. vidtk runs asciinema, ffmpeg, Chrome, git, and gh without reporting the command lines. Give the engine an onCommand callback (the engine stays silent), print commands at --verbose and --debug, and pin one in a golden.
