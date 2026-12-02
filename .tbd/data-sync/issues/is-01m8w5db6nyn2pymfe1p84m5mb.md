---
type: is
id: is-01m8w5db6nyn2pymfe1p84m5mb
title: Format and check Markdown with flowmark-rs in the gate
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dbwf3kj3y4dqecdz1gza
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:54.164Z
updated_at: 2026-12-02T19:58:54.862Z
---
typescript-lint-format-rules floor 1 and 6: Markdown is formatted with flowmark and checked in the gate. .prettierignore:10 excludes *.md and nothing checks Markdown. Run a pinned flowmark-rs through uvx (first-party, exemption recorded in SUPPLY-CHAIN-SECURITY.md) in fix and format:check, excluding goldens and tbd-managed files; CI installs uv with a SHA-pinned setup-uv.
