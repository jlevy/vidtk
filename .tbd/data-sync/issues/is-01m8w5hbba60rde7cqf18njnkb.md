---
type: is
id: is-01m8w5hbba60rde7cqf18njnkb
title: "Dependabot: apply the 14-day cool-off to GitHub Actions updates"
kind: task
status: closed
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T20:01:05.385Z
updated_at: 2026-12-02T22:03:56.501Z
closed_at: 2026-12-02T22:03:56.501Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
supply-chain-hardening, The Default: A 14-Day Cool-Off, applied to third-party code CI runs. .github/dependabot.yml proposes action SHA bumps as soon as they are released. Add a cooldown of 14 days if Dependabot supports it for github-actions (check the docs), else record why the weekly grouped review is the control.
