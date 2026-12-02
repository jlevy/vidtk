---
type: is
id: is-01m8w5e6qbqac6xepny1fqajqd
title: "Docs: footer on AGENTS.md and the skill, a docs check, and the golden review workflow"
kind: task
status: closed
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5ewn5ejs7c8p9rg7vkaeh
parent_id: is-01m8w4p52qvveynmqac6p5h50v
review: null
created_at: 2026-12-02T19:59:22.346Z
updated_at: 2026-12-02T22:03:56.336Z
closed_at: 2026-12-02T22:03:56.336Z
close_reason: "Done in PR #8 (repo-setup), green on all ten CI jobs at 0757b98."
resolution: null
duplicate_of: null
---
common-doc-guidelines (footer, navigable from the root) and golden-testing-guidelines (document the review workflow, test:golden --update, artifact lint). AGENTS.md and skills/vidtk/SKILL.md lack the footer. Add scripts/check-docs.ts (footer on human-authored Markdown, relative links resolve, every doc reachable from README, no machine-specific paths in goldens and fixtures), tests/golden/README.md, and npm run test:golden:update.
