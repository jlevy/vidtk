---
type: is
id: is-01m8wdhrfk205jfcnpxe99zsaq
title: "GUI same-frames compares on macOS only: ubuntu Chrome draws the stage differently twice from one take"
kind: task
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-02T22:21:07.443Z
updated_at: 2026-12-02T22:21:07.443Z
---
Measured in run 46977136753: on GitHub's ubuntu runner, vidtk's stage drawn twice from one take differs by up to 15 pixels a frame at the window corners (by 2), once 4 pixels by 12. phase-2-chrome be0551b limits the GUI same-frames step to macOS. Find the mechanism in Chrome's drawing on ubuntu (GPU/compositor flags, corner antialiasing) and restore the ubuntu leg, or record why it cannot be made deterministic.
