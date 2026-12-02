---
type: is
id: is-01m8w5khag9rsdygc4qnsjybbz
title: "Receipts: name the reader of each recorded SHA-256, or drop the digest"
kind: task
status: open
priority: 2
version: 1
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T20:02:17.039Z
updated_at: 2026-12-02T20:02:17.039Z
---
general-coding-rules, Cryptographic Hash Checks: a digest that is only ever recorded is ceremony; name the reader that refuses on it. Receipts record the SHA-256 of every source and output (README, Receipts). The publish read-back compares across an upload boundary, which is appropriate; check whether any reader compares the receipt digests, and drop the ones none does.
