---
type: is
id: is-01m8whyk0h7thep3mjhaetsgph
title: "#6 review M5: holds and loading pass vacuously with no busy selectors"
kind: bug
status: open
priority: 2
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T23:38:02.110Z
updated_at: 2026-12-03T01:45:18.641Z
---
verify/gui.ts:150-217; e2e assertion cannot fail. Fix: not applicable; example busy state.

## Notes

Fix staged on origin branch handoff/fix6 at 44904c7 (commit b36748b: holds/loading report not applicable without busy selectors; take record carries busy selectors; example gains a .loading busy state; e2e asserts both checks applicable). Not yet on phase-2-chrome: waiting on who drives #6/#8. Gates on that tree: ci:quality, npm test 431 passed, goldens 75, e2e:gui 2 passed.
