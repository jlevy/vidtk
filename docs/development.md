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
| `npm run e2e` | Take, render, and verify through real asciinema, Chrome, and ffmpeg |
| `npm run e2e:macos` | Build the macOS host and drive and film a page in it (macOS with Swift only) |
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

`scripts/measure-deliveries.sh <master> <dir>` derives each delivery variant the
[encoding guide](encoding-guide.md) compares from a kept master and prints their sizes;
rerun it when a profile changes, and update the guide’s measurements.

Update a golden after an intended change with
`node_modules/.bin/tryscript run --update 'tests/golden/*.tryscript.md'`, then review
the diff.

## Layout

```text
src/core/               typing model, profiles, receipts' provenance, env allowlist, cache, skill install
src/scenario/           the scenario schema (zod) for each backend
src/backends/terminal/  asciinema take, the in-PTY driver, asciicast handling
src/backends/macos/     the macOS host: its build, protocol client, and window and snapshot cameras
src/render/             DevTools session, stage server, fonts, capture and delivery
src/verify/             the frame check
src/cli/                commands (one module each) and output helpers
stage/terminal.html     the replay page, in play and capture modes
macos-host/             the Swift host the macOS backend builds on first use (docs/macos-host.md)
skills/vidtk/           the agent skill
scripts/                the CI gates and helpers
tests/                  unit tests, golden sessions, fixtures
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
