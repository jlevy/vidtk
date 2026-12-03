---
type: is
id: is-01m8ttwndr8gv41jjbwqcejz3k
title: Publish signed vidtk-cli 0.1.2 through GitHub OIDC
kind: task
status: closed
priority: 2
version: 10
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
parent_id: is-01m8trw22x1fwxjsj8m94pesr2
child_order_hints:
  - is-01m8x0pzb95bntb4rvhp636362
  - is-01m8x0q467dzwkqhnv9931t3zs
hold: null
hold_until: null
review: null
created_at: 2026-12-02T07:35:47.383Z
updated_at: 2026-12-03T09:16:24.839Z
started_at: 2026-12-03T04:18:46.591Z
closed_at: 2026-12-03T09:16:24.838Z
close_reason: Public npm latest 0.1.2 installed and ran cleanly; signed provenance verified against tag, artifact and workflow. Retry verified identical published bytes and completed GitHub immutable release, whose three downloads matched frozen assets byte for byte. Release run 47069870886 attempt 2.
resolution: null
duplicate_of: null
---
Ship the first public npm version through the protected GitHub tag workflow and operator gate. The prior protected runs ended before publication. Rehearse npm using the frozen local archive, verify both platform gates, compare tag and rehearsal hashes, approve via GitHub, and verify signed provenance, a clean install, and immutable GitHub assets.

## Notes

v0.1.0 was canceled before publication. v0.1.1 run 47060408438 passed both platform checks and received operator approval, but npm 11.17 parsed release/vidtk-cli-0.1.1.tgz as GitHub shorthand and stopped before upload. Registry still returned 404 for 0.1.1. PR #24 cf15001e resolves the archive path and tests literal npm --dry-run from the production layout in the nonprivileged package job. Local npm 11.17 dry run read the expected local name, version, size, and SHA-512. Fresh rehearsal 47065613902 and exact CI 47065633876 are running. The npm environment retains reviewer jlevy and allows exact v0.1.2 only. Both downstream mains already pin a8793853 and their postmerge CI is green. After publishing and verifying, the user wants Astra to review and stabilize the outstanding UX-continuity and other PRs.
