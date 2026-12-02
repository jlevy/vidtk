---
type: is
id: is-01m8w5khag9rsdygc4qnsjybbz
title: "Receipts: name the reader of each recorded SHA-256, or drop the digest"
kind: task
status: open
priority: 2
version: 2
labels:
  - repo-setup
dependencies: []
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T20:02:17.039Z
updated_at: 2026-12-02T21:52:29.277Z
---
general-coding-rules, Cryptographic Hash Checks: a digest that is only ever recorded is ceremony; name the reader that refuses on it. Receipts record the SHA-256 of every source and output (README, Receipts). The publish read-back compares across an upload boundary, which is appropriate; check whether any reader compares the receipt digests, and drop the ones none does.

## Notes

Finding (PR #8): only prepare reads a receipt digest, the delivered video's (src/publish/files.ts, receipt.provenance.sha256[receipt.video]). The take receipt's scenario and cast digests (src/backends/terminal/take.ts) and the render receipt's cast and master digests (src/render/capture.ts) have no reader. Dropping them changes the receipt format, so the receipts' owners decide; not changed in #8.
