---
type: is
id: is-01m8w5dv3tkfsn922hqsf0s3xv
title: "Release notes: changelog fragments assembled into the guideline's sections"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5dvghrp5fydnm7kgr44z3
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:10.457Z
updated_at: 2026-12-02T22:03:56.291Z
closed_at: 2026-12-02T22:03:56.291Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
release-notes-guidelines, Structure. CHANGELOG.md:3-32 is one flat list that every open PR edits. Add changelog.d/ fragments typed feature/fix/content/docs, a release-prep assembler that writes ## <version> with What's Changed and its sections, and a check on fragment form; restructure 0.1.0 under Features.
