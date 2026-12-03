---
type: is
id: is-01m8why5kh3p0eebdbkna0k4b9
title: "#3 review M3: printed commands drop --settings, so publish.* ignored and live set listed"
kind: bug
status: closed
priority: 2
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
review: null
created_at: 2026-12-02T23:37:48.398Z
updated_at: 2026-12-03T00:32:00.904Z
closed_at: 2026-12-03T00:32:00.903Z
close_reason: fixed in c92f696 on phase-3-publish
resolution: null
duplicate_of: null
---
prepare.ts:146-155, README.md:178. Fix: --settings in printed commands; match any id length.
