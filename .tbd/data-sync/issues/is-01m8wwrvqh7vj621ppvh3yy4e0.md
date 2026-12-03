---
type: is
id: is-01m8wwrvqh7vj621ppvh3yy4e0
title: Keep capture geometry stable and ignore fully clipped cursor motion
kind: bug
status: closed
priority: 2
version: 3
delegate: codex@spud10
labels: []
dependencies: []
parent_id: is-01m8wn3n1avgj8k8rqzg0xgjc2
hold: null
hold_until: null
review: null
created_at: 2026-12-03T02:47:08.784Z
updated_at: 2026-12-03T03:12:40.071Z
started_at: 2026-12-03T02:47:20.260Z
closed_at: 2026-12-03T03:12:40.068Z
close_reason: "Merged in vidtk PR #10 at c217ecae601db30ba182084be7cf523ea720b7f6. All thirteen hosted PR checks passed. The native AppKit and camera fixtures validate measured viewport geometry, and the retained Metabrowser master confirms exactly six false clipped-pointer expectations were removed."
resolution: null
duplicate_of: null
---
A real Metabrowser native take started at 1200×820 CSS pixels. The app viewport grew horizontally and shrank vertically during recording, while the camera resampled pixels to the original size. A later hover moved outside the filmed content. The frame verifier expected six raw cursor changes even though the master correctly painted identical pixels. Lock and validate native window geometry, and derive expected cursor changes from the same clipped state the stage displays. Exercise the actual retained Metabrowser trace and preserve strict frame hashing.
