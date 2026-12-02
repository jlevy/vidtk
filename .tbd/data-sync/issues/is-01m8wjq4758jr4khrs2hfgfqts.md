---
type: is
id: is-01m8wjq4758jr4khrs2hfgfqts
title: "#1 review L13: snap Chromium's private /tmp hides DevToolsActivePort"
kind: bug
status: open
priority: 3
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T23:51:26.174Z
updated_at: 2026-12-02T23:51:26.174Z
---
From the independent review of #1 (phase-1-terminal-npm @ 4e37637), L13: chrome.ts makes Chrome's profile with mkdtemp under os.tmpdir(). Snap Chromium gets a private /tmp, so the DevToolsActivePort file it writes there is invisible to vidtk, and launchChrome times out after START_BOUND_MS. Suggested fix: a profile under the vidtk cache directory. Caveat found while triaging: snap's home interface does not expose hidden directories such as ~/.cache, so the cache directory may not work for snap either; reading the port from Chrome's stderr line 'DevTools listening on ws://...' would not depend on any shared directory.
