---
type: is
id: is-01m8w5eyccfm0tes4qadnxgvb8
title: Route YAML call sites through the shared module
kind: task
status: open
priority: 2
version: 1
labels:
  - other-agent
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:46.571Z
updated_at: 2026-12-02T19:59:46.571Z
---
typescript-yaml-handling-rules: switch envelope.ts, settings.ts, and publish/declaration.ts to src/core/yaml.ts. The files belong to the GUI-core and publish agents until their branches settle.
