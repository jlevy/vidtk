---
type: is
id: is-01m8wmzy118kmk0b424rq7b4z6
title: "#3 review Lows L8-L11: README and guide commands, images beside the picture, unreachable hosts, set files written whole"
kind: task
status: closed
priority: 3
version: 2
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6ta0k9fhyeqmc94f134
review: null
created_at: 2026-12-03T00:31:11.904Z
updated_at: 2026-12-03T00:32:02.866Z
closed_at: 2026-12-03T00:32:02.865Z
close_reason: fixed in c92f696 on phase-3-publish
resolution: null
duplicate_of: null
---
Lows from the independent review of #3 (phase-3-publish @ ec6aca0), fixed on that layer: L8 README named a nonexistent publish command, its and the skill's embed example lacked --settings, and the GitHub guide said four printed steps where prepare prints five; L9 the offline check let a block show another image besides its picture, and the README claimed more than the check can see (an older set's opaque attachment URL outside the block has no name to find); L10 a host that could not be read was reported as mismatch; L11 prepare copied a member non-atomically, after hashing it.
