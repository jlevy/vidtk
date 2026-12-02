# Development

## Setup

```sh
npm ci            # installs from package-lock.json; lifecycle scripts stay off (.npmrc)
npm run build     # compiles src/ and scripts/ into dist/
```

Read [SUPPLY-CHAIN-SECURITY.md](../SUPPLY-CHAIN-SECURITY.md) before adding or upgrading
any dependency.

## Checks

| Command | Runs |
| --- | --- |
| `npm run ci:quality` | Prettier check, ESLint with zero warnings, `tsc`, and the workflow gate |
| `npm test` | Build, then the vitest unit tests |
| `npm run test:coverage` | The same with V8 coverage and its floor |
| `npm run test:golden` | The tryscript golden sessions in `tests/golden/` |
| `npm run e2e` | Take, render, and verify through real asciinema, Chrome, and ffmpeg; render the README embed in Chrome and, on macOS, WebKit |
| `npm run e2e:gui` | `make` the Chrome example in real Chrome and ffmpeg; every GUI check must pass |
| `npm run e2e:macos` | Build the macOS host, drive and film a page in it, and make the Chrome example on the `macos` backend (macOS with Swift, Chrome, and ffmpeg) |
| `npm run check:package-age` | Every locked package is past the 14-day cool-off |
| `npm run format` / `npm run lint` | Rewrite formatting and apply lint fixes |

CI (`.github/workflows/ci.yml`) runs all of them, and two checks that need the system
tools and a packed package:

- `scripts/ci/zero-install.sh vidtk-<version>.tgz` installs the tarball with `npx`
  into an empty `HOME`, makes the installed package read-only, and runs `doctor`, a
  terminal `make`, and on macOS a build of the macOS host from the installed sources,
  which proves vidtk writes nothing into its own package.
- `scripts/ci/same-frames.sh <dir>` renders the fixture take
  (`tests/fixtures/same-frames/`) with this checkout and with the toolkit before its
  capture changed (main at `248bbea`, driven through playwright-core), in the same
  Chrome, and compares the frames with `scripts/compare-frames.ts`.
- `scripts/ci/zero-install-gui.sh vidtk-<version>.tgz` does the same for a GUI `make`
  of `examples/chrome/` at scale 1, which proves the package ships the GUI stage.
- `scripts/ci/same-frames-gui.sh <dir>` renders the GUI fixture take
  (`tests/fixtures/same-frames-gui/take/`) with gui-demo's stage and composition, kept
  unchanged with their digests in `tests/fixtures/same-frames-gui/gui-demo/`, and with
  vidtk's, through the same capture loop in the same Chrome, and compares the frames.
  CI runs it on macOS only, where two draws of one take repeat; the workflow says why.
  Remake the take with the command in `tests/fixtures/same-frames-gui/take.yaml`.

`scripts/measure-deliveries.sh <master> <dir>` derives each delivery variant the
[encoding guide](guide/encoding.md) compares from a kept master and prints their sizes;
rerun it when a profile changes, and update the guide’s measurements.
`scripts/measure-channels.sh <master> <dir>` does the same for every channel profile’s
deliveries, with whether each is within its budgets and limits.

The GUI core is ported from Metabrowser’s gui-demo, and
`tests/gui-demo-pins.test.ts` holds it to gui-demo’s own outputs
(`tests/fixtures/gui-demo/pins.json`). A change that should alter what the GUI stage
draws must say so and regenerate the pins from a gui-demo export with
`node dist/scripts/pin-gui-demo.js <gui-demo dir>`; one that should not must leave them
passing.

Regenerate the JSON Schemas after a scenario or settings change with
`node dist/src/cli/main.js schema > schemas/scenario.schema.json` (and `--targets` for
`schemas/targets.schema.json`); `tests/schema.test.ts` fails until they are current.

Update a golden after an intended change with
`node_modules/.bin/tryscript run --update 'tests/golden/*.tryscript.md'`, then review
the diff.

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
src/publish/            delivery sets: prepare, the host read-back, the README embed and check, pruning
src/cli/                commands (one module each) and output helpers
stage/terminal.html     the replay page, in play and capture modes
stage/gui.html          the GUI stage, in play and capture modes
examples/               a terminal scenario, and a Chrome scenario with its static site
macos-host/             the Swift host the macOS backend builds on first use (docs/macos-host.md)
skills/vidtk/           the agent skill
schemas/                the scenario and target map JSON Schemas (`vidtk schema`), checked current by a test
docs/guide/             the guides `vidtk guide` prints, one topic per file, shipped in the package
scripts/                the CI gates and helpers
tests/                  unit tests, golden sessions, fixtures, the browser and pypi-camo harnesses
```

The engine reports through return values and callbacks; the command line owns all
output. The in-PTY driver is the exception: it is the recorded session itself.

## Conventions

- Results on standard output, progress on standard error; exit 0, 1 for a failed
  check, 2 for a usage or environment error.
- Files another step reads later are written whole (`src/core/fsutil.ts`); ESLint
  refuses a bare `writeFileSync`.
- Nothing writes into the package at run time; anything fetched or built goes in the
  cache (`src/core/cache.ts`).
- Track work as tbd beads (prefix `vt`).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
