---
type: is
id: is-01mapn5dg987z7hxrpxyk8wcke
title: "GUI video polish: studio framing, floating overlays, 1x auto-hiding cursor, key-hold, and smooth scroll"
kind: feature
status: closed
priority: 2
version: 8
refs:
  - kind: pr
    url: https://github.com/jlevy/vidtk/pull/33
    at: 2026-12-26T14:29:38.774Z
  - kind: pr
    url: https://github.com/jlevy/metabrowser/pull/1253
    at: 2026-12-26T14:29:38.775Z
delegate: antigravity-c53356d8@spud10.local
labels: []
dependencies: []
hold: null
hold_until: null
review: null
created_at: 2026-12-25T13:10:08.648Z
updated_at: 2026-12-29T16:26:28.186Z
started_at: 2026-12-25T13:11:03.051Z
closed_at: 2026-12-29T16:26:28.186Z
close_reason: "Merged PR #33 into main via merge commit."
resolution: null
duplicate_of: null
---
Upgrade Vidtk's GUI stage and driver for highly polished demos: crisp macOS-grade cursor SVGs with 1x scale under zoom, click press-dip, idle cursor fade-out, studio backdrop framing and selective floating overlays (keystroke pills + lower-third captions), clean hold_end fade-out, key hold support (e.g. Shift reveal on Chrome and macOS flagsChanged), and configurable smooth scroll.

## Notes

Consolidated PR #33 in 9ac318e (make --from, render/serve --settings, single-source studio defaults, validated image assets, render-time title_bar_mark_height, stepWindows step ownership, updated docs/skill/publishing guide, consolidated changelog.d fragments). Verified locally (verify, e2e, e2e:gui, e2e:macos, ci:same-frames-gui, ci:zero-install, check:commits, Metabrowser demo.mjs --check) and 13/13 GitHub Actions CI green on PR #33; guided review refreshed (8/8 ready). Ready for non-squash merge and v0.3.0 release prep.
