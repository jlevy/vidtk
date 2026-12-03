---
type: is
id: is-01m8wwrvqh7vj621ppvh3yy4e0
title: Keep capture geometry stable and ignore fully clipped cursor motion
kind: bug
status: in_progress
priority: 2
version: 2
delegate: codex@spud10
labels: []
dependencies: []
parent_id: is-01m8wn3n1avgj8k8rqzg0xgjc2
hold: null
hold_until: null
created_at: 2026-12-03T02:47:08.784Z
updated_at: 2026-12-03T02:47:20.261Z
started_at: 2026-12-03T02:47:20.260Z
---
A real Metabrowser native take started at 1200×820 CSS pixels. The app viewport grew horizontally and shrank vertically during recording, while the camera resampled pixels to the original size. A later hover moved outside the filmed content. The frame verifier expected six raw cursor changes even though the master correctly painted identical pixels. Lock and validate native window geometry, and derive expected cursor changes from the same clipped state the stage displays. Exercise the actual retained Metabrowser trace and preserve strict frame hashing.
