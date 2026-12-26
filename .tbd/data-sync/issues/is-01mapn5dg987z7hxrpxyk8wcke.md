---
type: is
id: is-01mapn5dg987z7hxrpxyk8wcke
title: "GUI video polish: studio framing, floating overlays, 1x auto-hiding cursor, key-hold, and smooth scroll"
kind: feature
status: in_progress
priority: 2
version: 4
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
created_at: 2026-12-25T13:10:08.648Z
updated_at: 2026-12-26T15:34:33.551Z
started_at: 2026-12-25T13:11:03.051Z
---
Upgrade Vidtk's GUI stage and driver for highly polished demos: crisp macOS-grade cursor SVGs with 1x scale under zoom, click press-dip, idle cursor fade-out, studio backdrop framing and selective floating overlays (keystroke pills + lower-third captions), clean hold_end fade-out, key hold support (e.g. Shift reveal on Chrome and macOS flagsChanged), and configurable smooth scroll.

## Notes

Added configurable GUI keystroke badge placement/size (stage.badges_position, stage.badges_size), optional declarative callout: step primitive (glass, light-glass, backdrop, scrim, solid) with opaque backdrop stateKey occlusion fix (b71b1bf), pushed to PR #33, 13/13 CI checks green.
