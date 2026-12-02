---
type: is
id: is-01m8w5can720che24snjxd65tc
title: "CI: split dependency policy into its own job and record measured job timeouts"
kind: task
status: open
priority: 2
version: 3
labels:
  - repo-setup
dependencies:
  - type: blocks
    target: is-01m8w5cba213ea8szby738y8kh
  - type: blocks
    target: is-01m8w5dafmms3yp6r591fgkv7f
parent_id: is-01m8w4p52qvveynmqac6p5h50v
created_at: 2026-12-02T19:58:20.835Z
updated_at: 2026-12-02T19:58:53.427Z
---
ci-and-gates-rules, Split Jobs and Give Every Runner Job a Measured Timeout. The quality job mixes format/lint/types with package age, signatures, and audits (ci.yml:24-46). The timeout comment (ci.yml:21-22) records no sample count, window, or slowest leg. Six completed runs 2026-12-02 give slowest healthy legs: quality 1.7 min, test 1.7, e2e 3.1, same-frames 5.5. Record the derivation beside each value; keep them provisional until a larger sample.
