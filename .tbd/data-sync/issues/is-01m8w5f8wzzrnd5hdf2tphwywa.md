---
type: is
id: is-01m8w5f8wzzrnd5hdf2tphwywa
title: "User: create the npm GitHub environment, limited to v* tags"
kind: task
status: open
priority: 2
version: 3
labels:
  - user
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:59:57.341Z
updated_at: 2026-12-02T20:00:09.612Z
---
release-engineering-rules, Isolate Publication Authority. gh api repos/jlevy/vidtk/environments returns none; release.yml's publish job names environment npm. Create it in Settings > Environments with a tag rule v* (and a required reviewer if wanted). Repository settings are outside every agent grant.
