---
type: is
id: is-01m8zr5dp6474wpwbgdma7mdqv
title: Keep the browser engine stable during macOS calibration CI
kind: bug
status: open
priority: 2
version: 1
labels: []
dependencies: []
created_at: 2026-12-04T05:24:20.805Z
updated_at: 2026-12-04T05:24:20.805Z
---
On main CI run 47272362457, the GUI capture passed all seven checks and calibration captured both controls. The installed CLI audit rejected the calibration because the engine identity differed. The runner reaped GoogleUpdater processes. Record both engine identities and check whether a browser update occurred between launches. If confirmed, run the capture and calibration with one pinned browser binary. Keep the calibration compatibility check.
