---
type: is
id: is-01m8w5datw7tpmv1dm950v9t7g
title: "ESLint: lint every extension, scope exceptions to files, restrict every write spelling, prove the floor with a contract check"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:53.787Z
updated_at: 2026-12-02T19:58:53.787Z
---
typescript-lint-format-rules floor 7 and Verifying the Floor; ci-and-gates-rules, Keep a Known Violation. eslint.config.js:14 lints only **/*.ts (tests/fixtures/fake-gh/*.mjs and eslint.config.js itself are unlinted); :77 turns no-control-regex off for every file; :25-29 restricts only node:fs, so node:fs/promises writeFile slipped in; :2-4 declines the contract check. Add js/mjs/cjs scope, file-scoped exceptions, all four fs spellings with named alternatives, switch-exhaustiveness-check, and scripts/check-eslint-contract.ts plus a probe fixture the gate must reject.
