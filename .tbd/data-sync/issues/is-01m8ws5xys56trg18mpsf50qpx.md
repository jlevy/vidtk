---
type: is
id: is-01m8ws5xys56trg18mpsf50qpx
title: "#6 review L9: src/gui names Chrome; coverage comment says never lower while #6 lowers floors"
kind: task
status: open
priority: 3
version: 1
labels:
  - review
dependencies: []
parent_id: is-01m8vzq6g4kw2gtkwswjh0sf3x
created_at: 2026-12-03T01:44:22.744Z
updated_at: 2026-12-03T01:44:22.744Z
---
src/gui/take.ts:21 imports Driver from ../backends/chrome/driver.js and :483 tests backend.name === 'chrome', contrary to #6's claim that src/gui names no backend; move the shared driver out of chrome/. vitest.config.ts:19 says 'never lower them' while #6 lowers the floors (repo-setup has since rewritten the comment).
