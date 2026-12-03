---
type: is
id: is-01m8x0pzb95bntb4rvhp636362
title: Pin the release packer and compare the approved tarball digest before publication
kind: task
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8ttwndr8gv41jjbwqcejz3k
created_at: 2026-12-03T03:56:01.256Z
updated_at: 2026-12-03T03:56:01.256Z
---
Rehearsal and tag each pack independently with floating Node 24 and its bundled npm. Pin the exact reviewed Node and npm toolchain, record versions in release evidence, and have the tag workflow compare the tarball SHA-256 and SRI to the approved rehearsal before publish. Until then the npm environment reviewer makes the digest comparison documented in docs/publishing.md.
