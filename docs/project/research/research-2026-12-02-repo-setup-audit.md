# Research: vidtk Repository Setup Against the tbd Guidelines

**Date:** 2026-12-02

**Status:** Audit complete; most fixes are in #8, and the rest are tracked under the
epic vt-xblh

A read-only audit of vidtk against the tbd guidelines, by the repository-setup agent.
It covers the six areas: packages, the CLI, release engineering, repository setup,
documentation, and the common guidelines.
References are to `origin/phase-2-chrome` (9a32f2e) unless a row says otherwise.
The epic is vt-xblh, with 46 beads; `tbd blocked` shows their order.

## Conformance

| Guideline | Rule | vidtk today | Action |
| --- | --- | --- | --- |
| ci-and-gates | One gate entry point, in fix and verify modes | AGENTS.md lists five commands; `ci:quality` covers only format, lint, types, and workflows | fix vt-coe2 |
| ci-and-gates | Keep shell at the invocation boundary | Gate logic lives in bash: `scripts/ci/*.sh`, and inline in `release.yml` and `ci.yml` | fix vt-spbt, vt-5x8v |
| ci-and-gates | Keep a known violation (config-contract check and probe) | `eslint.config.js` declines the contract check | fix vt-2wqe |
| ci-and-gates | Gates must not pass without running | `check-workflows` exits 0 when it finds no files; `check-package-age` asserts nothing is non-empty | fix vt-1pb8, vt-77xo |
| ci-and-gates | No scope holes | ESLint lints `**/*.ts` only, so the `.mjs` fixtures and `eslint.config.js` go unlinted | fix vt-2wqe |
| ci-and-gates | Split jobs by the question they answer; measured timeouts | One quality job; timeouts have no recorded derivation (slowest healthy runs: quality 1.7, test 1.7, e2e 3.1, same-frames 5.5 min) | fix vt-t25d |
| ci-and-gates | Caches are for performance only, and never on release | setup-node turns caching on automatically through `packageManager`, and `release.yml` would restore it | fix vt-2d31 |
| ci-and-gates | Track every relaxed check | The report-only dev-tool audit cites no bead; `no-control-regex` is off for every file | fix vt-ijsd, vt-2wqe |
| ci-and-gates | Hooks: pre-commit fixes, pre-push verifies | None | fix vt-4d23 (lefthook) |
| ci-and-gates, general-testing | Scrub ambient state | `src/` scrubs `GIT_*`; the tests spawn git with the inherited environment | fix vt-1znz, vt-l45u |
| ci-and-gates | Cancel superseded runs under a fixed namespace; serialize releases with `queue: max` | The group key uses `github.workflow`; release has no queue | fix vt-fs14, vt-5x8v |
| ci-and-gates | Least privilege, `persist-credentials: false`, SHA pins, lifecycle scripts off, audit in the gate | All in place | conforms (the checker gains rules in vt-1pb8) |
| lint floor 1 | Markdown formatted and checked (flowmark) | `*.md` excluded; nothing checks it | fix vt-bcni (needs flowmark-rs) |
| lint floor 1 | Format everything formattable | `stage/` excluded with no reason | fix vt-4sfj |
| lint floor 7 | Exceptions scoped to files | A global `no-control-regex` exception | fix vt-2wqe |
| typescript-rules | Track TypeScript ^6.0.3 | Pinned at 5.9.3; 6.0.3 is past the cool-off | fix vt-zzd6 |
| typescript-rules, filesystem | Atomic writes; restrict every `fs` spelling | Only `node:fs` is restricted; the Chrome screencast camera writes with `fs/promises` | fix vt-2wqe; call site vt-atk4 (GUI agent) |
| typescript-rules | No `index.ts` source modules | `src/backends/index.ts` | vt-g205 (GUI agent) |
| cli-tool | Colours, `NO_COLOR` and `--color` | Present, but stdout results are coloured by stderr’s TTY, and pre-parse misses `--color X` | fix vt-mi5t |
| cli-tool, error-handling | EPIPE on stdout and stderr, tested; SIGINT exits 130 | stdout only, untested; no SIGINT handler | fix vt-mi5t |
| cli-tool | Unexpected errors exit 1 | They exit 2 | decided: follow the guideline (vt-51bv) |
| cli-tool | BaseCommand pattern | A functional `context()` | fix vt-sqxi (after the command set settles) |
| cli-tool | Three-tier entry with the compile cache | `bin` points at `main.ts` directly | fix vt-1nut (measured) |
| cli-tool | Log subprocesses; `--debug` | asciinema, ffmpeg, Chrome, git, and gh run unlogged | fix vt-b1c3 |
| error-handling | Catch-and-replace keeps the cause | `CliError` has no `cause`; several sites drop it | fix vt-mi5t; call sites vt-hm1j (GUI and publish agents) |
| general-testing | A scoped, measured timeout raise | Raised globally to 20 s, unmeasured | fix vt-1znz |
| golden-testing | An update script, a review-workflow doc, and a lint for machine-specific content | Only the update command in the docs | fix vt-vhs8 |
| code-coverage | Starting floor 70/65/70/70 | 51/48/51/51 | fix vt-ogve (last) |
| sorting | Deterministic tiebreak | `check-package-age` sorts by name only | fix vt-77xo |
| yaml | Central options; detect conflict markers | The publish declaration has its own options; nothing detects conflict markers | vt-dqt9; call sites vt-o2ju |
| skill-patterns | The skill points and the CLI documents | SKILL.md restates the schema and centres GitHub | vt-dv9k (channels agent) |
| supply-chain | First-party exemption records the identity and approval | Only tryscript is named, with no approval recorded | fix vt-77xo; approval vt-j129 (user) |
| supply-chain | Cool-off for third-party code that CI runs | Dependabot proposes action bumps immediately | fix vt-wqyf |
| release-eng | The tag is on main; rehearse with an explicit commit; the full gate at publish | Not checked; dispatch releases any ref; e2e and zero-install are skipped | fix vt-5x8v |
| release-eng | Manifest and checksums; smoke-test the packed artifact; channel state; post-publish verification | None | fix vt-5x8v |
| release-eng | Recovery for every state; a checklist | Covers only a defective release | fix vt-1310 |
| release-notes | What’s Changed sections; one fragment per change | One flat CHANGELOG list that every PR edits | fix vt-s28s |
| commit-conventions | Conventional Commits | Plain subjects | fix vt-t9yp (from now on, no rewrites) |
| general-coding | Hashes only where a reader checks them | Receipt digests have no reader | fix vt-nesm |
| backward-compat | State the requirements once | Not stated | fix vt-fcb8 |
| common-doc | Standard footer; describe the present | AGENTS.md and SKILL.md lack the footer; the README says GUIs “are next” | fix vt-vhs8; vt-bbsk (channels agent) |
| agent-policy-grants | Policy block in AGENTS.md | None; all 8 policies unanswered | user: vt-1k9t |
| packages | `exports` encapsulation; packed-content check | No `exports` | fix vt-been |
| repo | SECURITY.md; private vulnerability reporting | Missing; reporting disabled | fix vt-202k; user: vt-1tp8 |

These conform: fail-fast gate order, the Node floor leg, the generated-schema drift
test, the tsconfig and lint floors 2–5, global CLI flags, data on stdout and diagnostics
on stderr, command groups, the e2e tier, the pinned and local-first skill install, the
npm cool-off and lockfile, OIDC with provenance and promoting the same bytes, ESM and
`engines`, the `files` allowlist, LICENSE, and the comment style.

## Status of the Fixes

As of pull request #8 (`repo-setup`), the top of the stack on #6; a bead closes when
that pull request is green.

- **Done in #8:** vt-fs14, vt-2d31, vt-t25d, vt-spbt, vt-coe2, vt-1pb8, vt-2wqe,
  vt-bcni, vt-1znz, vt-4d23, vt-zzd6, vt-been, vt-s28s, vt-5x8v, vt-1310, vt-t9yp,
  vt-vhs8, vt-fcb8, vt-202k, vt-77xo, vt-mi5t, vt-1nut, vt-b1c3, vt-8232, vt-dqt9,
  vt-l45u, vt-4sfj, vt-51bv, vt-wqyf, and vt-o2ju (every YAML read goes through
  `src/core/yaml.ts`, which #6 added, and ESLint refuses any other).
- **Done in #6:** vt-g205 (`src/backends/registry.ts`) and vt-atk4 (screencast frames
  written whole).
- **Follow-ups, open:**
  - vt-ogve: on the whole stack coverage is 61.3/58.6/64.9/61.1 (statements, branches,
    functions, lines), and the ratchet is 61/58/64/61; the starting floor 70/65/70/70 is
    not yet reached.
  - vt-ijsd: three advisories in development tools are reported, not failed, until the
    maintainer accepts each or vt-s8r0 updates the tools.
  - vt-hm1j: the cast reader and the YAML reader keep causes; the remaining call sites
    are the GUI and publish agents’.
  - vt-nesm: only `prepare` reads a receipt digest, the delivered video’s
    (`src/publish/files.ts`). The take receipt’s scenario and cast digests, and the
    render receipt’s cast and master digests, have no reader.
    Dropping them changes the receipt format, so the receipt’s owners decide.
- **Deferred:** vt-sqxi (BaseCommand) touches every command module, so it follows the
  stack.
- **The maintainer:** vt-1k9t, vt-tx6t, vt-5ffz, vt-1tp8, vt-j129, and vt-u6qx.

## Deliberate Improvements (recorded in docs/development.md, vt-fcb8)

1. CLI parity: a check fails for any command with neither a golden nor a named e2e
   exemption (vt-8232).
2. Every value is a setting, with its source printed and the guide pinned by a test.
3. Host-agnostic core: no host CLI is spawned from `src/`, enforced by a check (needs
   vt-8x9v).
4. Content-addressed delivery sets: the same name always means the same bytes.
5. `switch-exhaustiveness-check` as an error, in place of hand-written `never` defaults.
6. A packed-file-list check plus an installed-bin smoke test in place of publint, valid
   only while vidtk exposes no library entry point.
7. Changelog fragments, an addition the guideline doesn’t cover.

Not taken, because each would trade a property away: exit 2 for unexpected errors, and
skipping BaseCommand.

## Steps Only the Maintainer Can Take

- **vt-1k9t: policy grants for vidtk.**
  - Recommended: github-workflows, github-editing, github-stacked-prs, and subagents
    granted; github-merge confirm-session; pr-review-requirements standard; pr-delivery
    opt-in; linear asked separately.
  - Metabrowser has: merge autonomous, linear custom.
- **vt-tx6t:** create the GitHub `npm` environment, limited to `v*` tags.
- **vt-5ffz:** add rulesets for `main` and `v*` tags.
- **vt-1tp8:** turn on private vulnerability reporting (Settings → Code security).
- **vt-j129:** approve first-party exemptions (tryscript; flowmark-rs on PyPI), or
  accept pinning versions already past the cool-off.
- **vt-u6qx:** the npm bootstrap publish and trusted-publisher registration.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
