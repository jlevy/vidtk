---
type: is
id: is-01m8w5cba213ea8szby738y8kh
title: "CI: gate development-tool advisories through a tracked exception list"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:21.503Z
updated_at: 2026-12-02T19:58:21.503Z
---
ci-and-gates-rules, Track Every Disabled or Relaxed Check. ci.yml:43-46 runs npm audit for dev tools as report-only with '|| echo ::warning', with no tracker ID or expiry. Replace with a gated audit whose accepted advisories are listed with their bead (vt-s8r0) and expiry date, failing on any other advisory or an expired entry.
