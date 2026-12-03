---
type: is
id: is-01m8wn3n1avgj8k8rqzg0xgjc2
title: Stabilize and verify vidtk main stack and downstream submodules
kind: task
status: closed
priority: 1
version: 12
delegate: codex-vidtk-stabilization
labels: []
dependencies: []
child_order_hints:
  - is-01m8wwrvqh7vj621ppvh3yy4e0
  - is-01m8x09h5x3kd6f14frdj7xggz
  - is-01m8x15a1b5k1vktmf0h969jh9
hold: null
hold_until: null
review: null
created_at: 2026-12-03T00:33:13.769Z
updated_at: 2026-12-03T05:05:16.025Z
started_at: 2026-12-03T00:33:25.887Z
closed_at: 2026-12-03T05:05:16.024Z
close_reason: "Vidtk runtime stack and fixed-geometry #10 landed. FDU main a9ee1cc passed all 21 checks and recorded 35/35 expected changes. Metabrowser stack #988 landed at 114eccd, exact native filmed merge tree 028c611, with 10/10 recording checks, 443/443 changed frames, zero loading, and 48 post-merge CI checks plus macOS app green. Both downstream mains pin c217ecae. README, research, public guides and release safeguards merged via vidtk #12. The distinct npm first release is tracked in vt-u6qx."
resolution: null
duplicate_of: null
---

## Notes

The user authorized full stabilization and dependent merges without creating a release. Vidtk stack 7 (#1, #2, #3, #5, #4, #6, #8, #9) merged into main 06de66076af0fb2535713c83aea724dfb95ca279, whose tree exactly matches shared pin 1f02fa6216bed363e2c84a5cc90a3e5e21933545. Final PR gates 47016403128 and 47016796020 passed all 12 and 13 jobs. FDU #249 merged at 09b11a6fef61079542c4c804ace815b04920056f; its committed gitlink matches 1f02fa6, CI 47017065651 passed 21 applicable jobs, and its clean-tree real recording has 34/34 frame changes. Monitoring main workflows 47019446176 and 47019575404. Metabrowser #1016 clean candidate 1cfb33a5 uses the same pin. Its integrated native take recorded all 16 steps with zero visible busy states over 25.4 seconds, after relocation to the private APFS scratch volume. Full movie verification, its local pre-push test, guided review, and the five-layer stack 988 merge remain pending. No release was cut.

## Hand-off from the Claude vidtk build session (2026-12-03)

The user chose Codex to drive vidtk; the Claude session stood down and pushes nothing more to jlevy/vidtk, fdu, or Metabrowser vendor pins.

**Stack 7 as the Claude session left it** (before the Codex merge above). Each layer's independent review: one Claude reviewer per PR, findings verified; every High and Medium is a `review`-labelled bead.
- #1 phase-1-terminal-npm ea3873d, CI 8/8, guide ready. Closed: vt-qwhl (H1 Chrome flags, 1e9ce7b), vt-dsrb (M2 capture cleanup, f6a9dfa), vt-31kx (M5 dirty flag, a494cb8). Release findings vt-mzn6, vt-rbet, vt-ybye were handled on #8 (8004d78; plan() main check).
- #2 phase-1-settings b2ba7a0, CI 8/8, guide ready. Closed vt-kk6x, vt-2eqq, vt-66du, vt-1ibb, vt-6byz (1dac7f8).
- #3 phase-3-publish c92f696, CI 8/8, guide ready. Closed vt-8akw (H1 prune guide), vt-yxl2, vt-vx9e, vt-xeyw, vt-q1m2, vt-fn2k, vt-rufn (c92f696).
- #5 phase-3-channels ad02df7, CI 8/8, guide ready. Closed vt-n48g (ad02df7).
- #4 phase-2-gui-core b1a851d, CI 8/8, guide ready (15 steps). Closed vt-n18a, vt-e4yf, vt-3zay, vt-27bp (b1a851d).
- #6 phase-2-chrome 04bcbfb (Codex), CI 10/10; its guide was still pinned to be0551b with no Independent review section when the Claude session stopped. vt-tyac, vt-5nne, vt-thh2, vt-gcce were fixed by Codex on #8 (03ee3a1, bc0cae3, 56b391d).
- #8 repo-setup: Codex head 1aa664d, CI 12/12.

**Unmerged Claude work on origin, for Codex to take or close:**
- handoff/fix6 at 44904c7 (on 04bcbfb): b36748b M5 vt-ep0j (holds/loading "not applicable" without busy selectors; example gains a .loading busy state; e2e asserts both applicable); 8921b7a vt-9p7q (DELIVERY_RECEIPT_KINDS in src/core/receipts.ts on top of 03ee3a1's z.enum; sets test prepares GUI-render receipts; GUI e2e runs prepare on the tour); 44904c7 #6 Lows 6-8 (stage server 400/403 on bad escape and foreign Host; host-name hygiene word-bounded and empty names skipped; hover-without-wait documented).
- handoff/h1-leak-tests at bc1666f (on handoff/fix6): vt-tyac leak tests, a unit test plus a real-Chrome e2e that makes frames unwritable mid-take and asserts exit 1 without a stack trace, every Chrome pid with the take's profile gone, no vidtk-chrome-* profile left, no scenario server left. They FAIL without and PASS with 03ee3a1's camera fix, so they belong with that fix. 03ee3a1 and bc0cae3 test the cameras alone, not a failed take's leftovers.
- phase-2-macos ce7bd25 (no PR): the macOS layer, bead vt-nkgo (what it must adapt to from #8 is listed there).

**Open beads:** vt-ep0j and vt-9p7q (fixed only on handoff/fix6); vt-4hju (#6 L9: src/gui names Chrome); vt-lpkk (GUI setup runs lack gui-demo's settleForSetup, a parity gap); vt-nkgo (macOS layer); vt-ezst and vt-80ud (same-frames); vt-zz49 (verify does not time coalesced pointer and wheel events). Deferred Lows: vt-m08g, vt-hq42, vt-5s4x, vt-pjvh. Repo follow-ups: vt-sqxi, vt-ogve, vt-nesm, vt-ijsd, vt-hm1j, vt-bqyj. User items: vt-1k9t, vt-tx6t, vt-5ffz, vt-1tp8, vt-j129, vt-u6qx.

**README demo requirements** (Metabrowser quick-macos-frame): made through vidtk so its deliveries carry vidtk receipts that `prepare` accepts (vt-9p7q); full native window, overlays off; WebP at 60 fps quality 90, plus GIF, reduced-motion still and MP4; verify must pass every check, and the macOS TCC check must show no non-preflight request. Earlier takes failed holds and loading on Metabrowser app busy states, not on the port: mb-qmjn (#977's change line pending: the lane drops queued read-ahead on preemption, fce6602f5) and mb-9d6b ("Loading the guide" while guided-review.js imports on demand, f62315035). A separate Metabrowser session fixes those; evidence is in their notes and in the Metabrowser worktree's attic/gr/.

**Consumer pins:** fdu#249 (per the notes above, merged with vendor/vidtk at 1f02fa6). Metabrowser #1016 (claude/vendor-vidtk, stacked on #1014 in stack 988) has vendor/vidtk at c217eca on origin. Both should pin vidtk main's merge commit once it is final; vidtk merges by merge commit, never squash, so pinned commits stay reachable.

**WIP PRs for the Claude session's unmerged work (2026-12-03, at the user's request):** jlevy/vidtk#13 (handoff/fix6: vt-ep0j, vt-9p7q, #6 Lows 6-8; conflicts with main), jlevy/vidtk#14 (handoff/h1-leak-tests, stacked on #13: vt-tyac leak tests), jlevy/vidtk#15 (phase-2-macos: the macOS layer, vt-nkgo; likely partly superseded by #9, conflicts with main). All drafts; none ran on CI or has a guided review.
