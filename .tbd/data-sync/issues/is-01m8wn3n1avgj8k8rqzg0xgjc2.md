---
type: is
id: is-01m8wn3n1avgj8k8rqzg0xgjc2
title: Stabilize and verify vidtk main stack and downstream submodules
kind: task
status: in_progress
priority: 1
version: 3
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
hold: null
hold_until: null
created_at: 2026-12-03T00:33:13.769Z
updated_at: 2026-12-03T00:39:54.033Z
started_at: 2026-12-03T00:33:25.887Z
---

## Notes

Scope: stabilize and merge vidtk stack 7, verify FDU and Metabrowser at durable submodule pins, and leave main usable without publishing a release. At review start: #3 c92f696 fixes publish findings; the separate gui worktree is propagating it into #5. At repo-setup: working changes cover checkout onboarding, changelog footers, GUI receipts, camera failures, take-directory safety, and screenshot retention. Required local scratch /Volumes/spud-ext2 is unavailable. Both downstream sets of demo scenarios passed dry-run or validation; actual new recordings remain pending. Native macOS branch ce7bd25 is required for Metabrowser and is outside the stack.
