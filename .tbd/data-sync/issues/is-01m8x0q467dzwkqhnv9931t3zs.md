---
type: is
id: is-01m8x0q467dzwkqhnv9931t3zs
title: Verify existing npm and GitHub release evidence on retry
kind: task
status: in_progress
priority: 2
version: 2
delegate: codex@spud10
labels: []
dependencies: []
parent_id: is-01m8ttwndr8gv41jjbwqcejz3k
hold: null
hold_until: null
created_at: 2026-12-03T03:56:06.214Z
updated_at: 2026-12-03T05:24:32.995Z
started_at: 2026-12-03T05:24:32.989Z
---
The npm retry accepts identical package integrity without checking provenance or expected dist-tag. The GitHub retry compares the SHA256SUMS asset alone and treats any failed download as a missing release. Distinguish absent from unavailable, then verify metadata, actual tarball bytes, and all assets. The publishing runbook documents the manual checks pending this change.
