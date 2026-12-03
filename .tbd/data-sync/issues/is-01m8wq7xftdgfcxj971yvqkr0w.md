---
type: is
id: is-01m8wq7xftdgfcxj971yvqkr0w
title: "GUI scenario url: $word expansion refuses a query such as ?$top=5, and the url is not validated"
kind: task
status: open
priority: 3
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-03T01:10:30.648Z
updated_at: 2026-12-03T01:10:30.648Z
---
Independent review of #4, L10, deferred. The GUI scenario's url expands $VAR and ${VAR} from the environment (src/scenario/vars.ts), so an OData-style query such as ?$top=5 is refused as an unset variable, with no way to write a literal $. The url is also never checked as a URL. Options: a $$ escape, or expanding only [A-Z_][A-Z0-9_]* names; and new URL() at load. A semantics change for every expanded field, so it needs a decision.
