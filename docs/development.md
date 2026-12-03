# Development

## Setup

```sh
npm ci                  # installs from package-lock.json; lifecycle scripts stay off (.npmrc)
npm run build           # compiles src/ and scripts/ into dist/
npm run hooks-install   # once per clone: lefthook's pre-commit, commit-msg, and pre-push hooks
```

Markdown formatting runs flowmark-rs through `uvx`, so install
[uv](https://docs.astral.sh/uv/) too.
Read [SUPPLY-CHAIN-SECURITY.md](../SUPPLY-CHAIN-SECURITY.md) before adding or upgrading
any dependency.

## Use vidtk as a Submodule

Commit the `vendor/vidtk` Git link in the consuming repository to pin its version.
From that repository’s root, initialize the pinned checkout and build it from its
committed lockfile:

```sh
git submodule update --init vendor/vidtk
npm --prefix vendor/vidtk ci --ignore-scripts
npm --prefix vendor/vidtk run build
node vendor/vidtk/dist/src/cli/bin.cjs doctor
```

Run the same entry point from the consuming repository for `make`, `check`, and the rest
of the CLI. For example, pass `make` a scenario path from that repository and an output
directory such as `--out out/demo`. Build again when the Git link changes.

## The Gate

One command in each mode:

- `npm run fix` rewrites what can be fixed: Prettier, flowmark-rs, and ESLint’s fixes.
- `npm run verify` is the handoff gate; it changes nothing, and CI runs every part of it
  (`check-workflows` fails if a part has no CI step).

| Part of `npm run verify` | Checks |
| --- | --- |
| `ci:quality` | Prettier and flowmark-rs in check mode, ESLint with zero warnings, `tsc`, the lint contract (`scripts/check-eslint-contract.ts`), the workflows (`scripts/check-workflows.ts`), and the changelog fragments |
| `ci:deps` | Every locked package is past the 14-day cool-off, registry signatures, and advisories (`scripts/check-advisories.ts`) |
| `test:coverage` | Build, then the vitest unit tests with V8 coverage and its floor |
| `test:golden` | The tryscript golden sessions in `tests/golden/` |
| `check:package` | The packed file list, and the installed bin (`scripts/check-package.ts`) |

CI (`.github/workflows/ci.yml`) splits these into jobs by the question each answers, and
adds the checks that need asciinema, Chrome, and ffmpeg:

- `npm run e2e` takes, renders, and verifies through the real tools, and renders the
  README embed in Chrome and, on macOS, WebKit.
- `npm run ci:zero-install` installs the packed tarball with `npx` into an empty `HOME`,
  makes the installed package read-only, and runs `doctor` and a terminal `make`, which
  proves vidtk writes nothing into its own package.
  On macOS it also builds the native host from the installed Swift sources into the user
  cache.
- `npm run e2e:macos` builds the host, drives and films a WKWebView, and verifies the
  example tour on the native backend.
- `npm run ci:same-frames -- <dir>` renders the fixture take
  (`tests/fixtures/same-frames/`) with this checkout and with the toolkit before its
  capture changed (main at `248bbea`, driven through playwright-core), in the same
  Chrome, and compares the frames with `scripts/compare-frames.ts`.
- `npm run e2e:gui` makes the Chrome example (`examples/chrome/`) in real Chrome and
  ffmpeg; every GUI check must pass.
- `npm run ci:zero-install -- --gui` does the zero-install check with a GUI `make` of
  `examples/chrome/` at scale 1, which proves the package ships the GUI stage.
- `npm run ci:same-frames-gui -- <dir> [take-dir]` renders the GUI fixture take
  (`tests/fixtures/same-frames-gui/take/`) with gui-demo’s stage and composition, kept
  unchanged with their digests in `tests/fixtures/same-frames-gui/gui-demo/`, and with
  vidtk’s, through the same capture loop in the same Chrome, and compares the frames.
  CI runs it on macOS only, where two draws of one take repeat; the workflow says why.
  Remake the take with the command in `tests/fixtures/same-frames-gui/take.yaml`.
- `npm run ci:install-tools -- <bin-dir>` installs the pinned asciinema and ffmpeg.

Every gate decision is a TypeScript program in `scripts/` with tests beside it
(`tests/gates.test.ts`, `tests/scripts.test.ts`); workflows and package scripts only
call them. Each program that could pass while checking nothing fails instead: no
workflows, no jobs, no commits in a range, or a lint probe that draws no report.

`scripts/measure-deliveries.sh <master> <dir>` derives each delivery variant the
[encoding guide](guide/encoding.md) compares from a kept master and prints their sizes;
rerun it when a profile changes, and update the guide’s measurements.
`scripts/measure-channels.sh <master> <dir>` does the same for every channel profile’s
deliveries, with whether each is within its budgets and limits.

## Hooks

`lefthook.yml` runs `npm run fix` before a commit (staging what it fixes), checks the
commit’s subject, and runs `npm run verify` before a push.
Hooks are local feedback: CI runs everything again, so a `--no-verify` commit cannot
land unchecked. Each hook command runs through `scripts/scrub-git-env.mjs`, which drops
the `GIT_*` variables Git exports into hooks, and `tests/setup.ts` does the same for
every test, so a fixture repository never acts on this one.

## Tests and Goldens

vitest’s default 5-second test timeout holds for the unit tests; a file that needs more
raises it for itself, with the measurement beside it (`tests/embed-browser.test.ts`).

A golden session (`tests/golden/*.tryscript.md`) is a command line and its exact output.
After an intended change:

1. Run `node_modules/.bin/tryscript run --update 'tests/golden/*.tryscript.md'`.
2. Review the diff as you would code: every changed line is a change a user sees.
3. Commit the goldens with the change that caused them.

`npm run check:docs` refuses a golden holding a path from the machine that recorded it,
such as a home directory.

The GUI core is ported from Metabrowser’s gui-demo, and `tests/gui-demo-pins.test.ts`
holds it to gui-demo’s own outputs (`tests/fixtures/gui-demo/pins.json`). A change that
should alter what the GUI stage draws must say so and regenerate the pins from a
gui-demo export with `node dist/scripts/pin-gui-demo.js <gui-demo dir>`; one that should
not must leave them passing.

The frame analysers in `src/measure/` are proved on synthetic sequences made in code
(`scripts/measure-fixtures.ts`), each defect beside a clean control, so their tests and
golden (`tests/golden/measure.tryscript.md`) need no ffmpeg; the real fixture take’s
pins in `tests/measure.test.ts` run only where ffmpeg is installed.
The calibration profile is proved on three fixtures, each one real Chrome step with its
frames stored as PNG at the analysis size, which vidtk reads without ffmpeg:
`tests/fixtures/calibration/` (the two-frame hitch),
`tests/fixtures/calibration-shift/`, and `tests/fixtures/calibration-flash/`.
`node dist/scripts/calibration-fixture.js <calibration dir> <run> <cue> <out dir> [<before
ms> <after ms>]` makes one from a `vidtk calibrate` directory, keeping the frames from
`before` ms before the cue’s defect to `after` ms after it.
The three were made from run 1 of the second Chrome profile in
`docs/project/research/research-2026-12-02-capture-calibration.md` (load 12.1 on 10
cores), with `hitch2 150 350`, `shift 150 150`, and `flash 150 150`.

Regenerate the JSON Schemas after a scenario or settings change with
`node dist/src/cli/bin.cjs schema > schemas/scenario.schema.json` (and `--targets` for
`schemas/targets.schema.json`); `tests/schema.test.ts` fails until they are current.

## Layout

```text
src/core/               typing model, profiles, receipts' provenance, env allowlist, cache, skill install, guides;
                        the GUI core: pointer model, keys, track, page helper, composition, overlays, checks
src/scenario/           the scenario envelope (YAML or Markdown front matter), each backend's schema
                        (zod), and the JSON Schema generated from them
src/backends/           the GUI seams every GUI backend implements (transport.ts, camera.ts), and
                        the registry of the backends this build films (registry.ts)
src/backends/chrome/    the Chrome backend: session, driver, screencast and stepped cameras
src/gui/                the GUI take: setup, server, lifecycle, the step loop, its receipt
src/stage/              the GUI stage's page script, built into dist/ and served beside stage/gui.html
src/backends/terminal/  asciinema take, the in-PTY driver, asciicast handling
src/backends/macos/     the macOS host: its build, protocol client, and window and snapshot cameras
src/render/             DevTools session, stage server, fonts, capture and delivery
src/verify/             the frame check, the GUI checks, and the GUI loading audit
src/measure/            frame metrics: the analysis core (no I/O), ffmpeg decoding, and metrics.json;
                        the calibration stage's decoder and the capture profile
src/calibrate/          `vidtk calibrate`: the calibration scenarios, filming, measuring, and the terminal's
src/publish/            delivery sets: prepare, the host read-back, the README embed and check, pruning
src/cli/                commands (one module each) and output helpers
stage/terminal.html     the replay page, in play and capture modes
stage/gui.html          the GUI stage, in play and capture modes
stage/calibrate*        the calibration stage, and the terminal calibration's script
examples/               a terminal scenario, a Chrome scenario with its static site, and the calibration
macos-host/             the Swift host the macOS backend builds on first use (docs/macos-host.md)
skills/vidtk/           the agent skill
schemas/                the scenario and target map JSON Schemas (`vidtk schema`), checked current by a test
docs/guide/             the guides `vidtk guide` prints, one topic per file, shipped in the package
changelog.d/            one fragment per user-visible change, assembled at release
scripts/                the gate and release programs
tests/                  unit tests, golden sessions, fixtures, the browser and pypi-camo harnesses
```

The engine reports through return values and callbacks; the command line owns all
output. The in-PTY driver is the exception: it is the recorded session itself.
Every program vidtk runs starts through `src/core/commands.ts`, which announces it on a
diagnostics channel; `--verbose` prints each command line and `--debug` how each ended
(`src/cli/lib/output.ts`), and ESLint refuses a spawn from anywhere else in `src/`.

## Conventions

- Results on standard output, progress on standard error; exit 0, 1 for a failed check
  or an unexpected error, 2 for a usage or environment error.
- Files another step reads later are written whole (`src/core/fsutil.ts`); ESLint
  refuses every spelling of a direct write.
- Nothing writes into the package at run time; anything fetched or built goes in the
  cache (`src/core/cache.ts`).
- Commit subjects follow Conventional Commits with the agentic types
  (`tbd guidelines commit-conventions`): `feat`, `fix`, `style`, `refactor`, `test`,
  `chore`, `docs`, `plan`, `research`, `ops`, and `process`. The commit-msg hook checks
  each one, and CI checks a pull request’s own commits; commits from before the
  convention are not rewritten.
- Each user-visible change adds a fragment to [changelog.d](../changelog.d/README.md).
- Track work as tbd beads (prefix `vt`).

## Compatibility

Answers to `tbd guidelines backward-compatibility-rules`, for every change until one of
them stops holding:

- **Internal code:** DO NOT MAINTAIN. One package; every caller updates in the change.
- **Library APIs:** N/A. vidtk exposes no library: `exports` names only `package.json`.
- **Command line:** DO NOT MAINTAIN during 0.x. Users pin a version
  (`npx vidtk@<version>`), so a changed command, flag, or exit code ships as a breaking
  change in a new version, with a changelog fragment and `!` in the commit subject.
- **Server APIs, plugin APIs, persisted client state, database schemas:** N/A.
- **File formats:** VERSION + FAIL FAST once released.
  Scenarios, receipts, and delivery-set manifests are written by one version and read by
  another; no released version has written one yet (0.1.0 is unpublished), so today they
  change freely.
- **The agent skill:** DO NOT MAINTAIN. It is pinned to the package version it ships
  with (`tests/skill.test.ts`).

Revisit these after the first release to npm.

## Divergences From the Guidelines

Each is a strict improvement: it keeps everything the guideline’s rule protects and adds
a property, and a check enforces it.

| Guideline and rule | vidtk | Why it is stricter | Enforced by |
| --- | --- | --- | --- |
| ci-and-gates: save caches only from the default branch | No Actions cache at all: `cache-mode: none` in every workflow, setup-node and setup-uv caching off | No cache can change a gate’s result or a release’s bytes, so there is no cache trust to establish | `scripts/check-workflows.ts` |
| ci-and-gates and release-eng: serialize a release identity with `queue: max` | One queue for every publication of vidtk to npm | Two versions can never publish at once either | `scripts/check-workflows.ts` |
| typescript-cli-tool: a `never` default proves a switch exhaustive | `switch-exhaustiveness-check` at error | The compiler finds the missing case at lint time, including in switches nobody wrote a default for | `scripts/check-eslint-contract.ts` |
| pnpm-monorepo-patterns and release-eng: check a package with publint | The packed file list is derived from the sources and tracked files, and the installed bin runs | Equivalent while vidtk exposes no library entry point; it also refuses a stray file and checks the installed bin and `exports` | `scripts/check-package.ts` |
| release-notes: one section per release | One fragment per change in `changelog.d/`, assembled at release | No two pull requests edit the same changelog lines, and each fragment’s form is checked | `scripts/changelog.ts check` |
| cli-agent-skill-patterns: the CLI documents itself | No command may spawn a host’s CLI (`gh`, `glab`); it prints the steps instead | The core works for every host, and a test fails on any new spawn | `tests/no-host-cli.test.ts` |
| typescript-cli-tool: log each external command with `output.command()` at `--verbose` and `--debug` | One spawn wrapper announces every program on a diagnostics channel; the command line prints the command at `--verbose` and its exit at `--debug` | No call site can forget to log, and the engine stays free of output | ESLint (`eslint.config.js`), `tests/cli-core.test.ts`, the `--debug` golden in `tests/golden/publish.tryscript.md` |
| golden-testing: golden sessions for the CLI | Every registered command has a golden that runs it, or a named test and a reason a golden cannot | A new command cannot ship without a transcript, and a stale exemption fails | `tests/parity.test.ts` |

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
