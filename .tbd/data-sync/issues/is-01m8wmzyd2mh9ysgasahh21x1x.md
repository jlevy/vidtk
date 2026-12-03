---
type: is
id: is-01m8wmzyd2mh9ysgasahh21x1x
title: "#3 review L12: the tracked-media check matches any <demo>.<ext> basename anywhere in the tree"
kind: task
status: open
priority: 3
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
created_at: 2026-12-03T00:31:12.289Z
updated_at: 2026-12-03T00:31:12.289Z
---
From the independent review of #3 (phase-3-publish @ ec6aca0), L12, deferred: check.ts's tracked-media check flags any tracked file whose basename is <demo>.<ext> or <demo>-<hex>.<ext> anywhere, such as tests/fixtures/embed/demo.gif, so a repository with such a fixture fails vidtk check. The reviewer suggests matching set-shaped names only; that would also stop catching a committed out/demo.gif or images/demo.gif, the pre-vidtk pattern the check exists for. Decide which files count as demo media (set-shaped names, files under the out directory, or a publish setting naming paths to ignore) before changing it.
