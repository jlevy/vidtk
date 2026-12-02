---
type: is
id: is-01m8w5hbba60rde7cqf18njnkb
title: "Dependabot: apply the 14-day cool-off to GitHub Actions updates"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T20:01:05.385Z
updated_at: 2026-12-02T20:01:05.385Z
---
supply-chain-hardening, The Default: A 14-Day Cool-Off, applied to third-party code CI runs. .github/dependabot.yml proposes action SHA bumps as soon as they are released. Add a cooldown of 14 days if Dependabot supports it for github-actions (check the docs), else record why the weekly grouped review is the control.
