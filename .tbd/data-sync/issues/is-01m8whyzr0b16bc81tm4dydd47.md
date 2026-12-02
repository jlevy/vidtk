---
type: is
id: is-01m8whyzr0b16bc81tm4dydd47
title: "#1 review L/M6: release publishes from a tag on any commit, and from a tag-ref workflow_dispatch"
kind: bug
status: open
priority: 2
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T23:38:15.166Z
updated_at: 2026-12-02T23:38:15.166Z
---
release.yml: no ancestor-of-main check; publish runs when ref_type==tag even on dispatch. Owned by #8 release.yml.
