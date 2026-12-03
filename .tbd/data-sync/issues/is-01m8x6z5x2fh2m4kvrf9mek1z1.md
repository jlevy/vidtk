---
type: is
id: is-01m8x6z5x2fh2m4kvrf9mek1z1
title: "Calibrate: find why the macOS window take recorded a Full Disk Access request"
kind: task
status: open
priority: 2
version: 1
labels: []
dependencies: []
parent_id: is-01m8x024gm5hv2twbv47kx5fac
created_at: 2026-12-03T05:45:21.569Z
updated_at: 2026-12-03T05:45:21.569Z
---
The one macOS calibrate probe failed vidtk's own TCC audit: com.anthropic.claude-code, vidtk-macos-host and com.apple.sandboxd requested kTCCServiceSystemPolicyAllFiles without a preflight at 2026-12-02 21:33:54. Find which file access caused it (receipt in attic/cal/macos-probe/run-1.take/receipt.json), remove it, then measure the macOS profile. Also: the page drew at 30.3 Hz in the host and hitch controls were not filmed cleanly.
