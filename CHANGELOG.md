# Changelog

## 0.2.0

Check how a web app or macOS window responds to input with a recording made under the
same capture settings.
The frame measurements are advisory.

### Features

- Run `vidtk calibrate <scenario>` to check whether the scenario’s capture setup can
  observe known motion and a blank frame.
  Use the report with `vidtk audit --calibration` to check the app take’s capture setup
  and see its raw frame measurements.
- `vidtk audit` measures each step of a GUI take from its frames: the time from the
  step’s first input to the first change and to the settle, frames missed while content
  moved, one-frame flashes, and blank frames.
  It prints them under each step and writes them into the take directory as
  `metrics.json`, which a retake replaces.
  The numbers are advisory, and no check fails on them; a take whose frames cannot be
  measured is still audited.
  Activity that resumes after an unexplained long gap leaves settle unconfirmed and
  pacing incomplete; its gap durations are recorded as `unexplained_gaps_ms`.

### Guidelines and content

- The bundled vidtk skill explains how to calibrate a capture, audit an interaction, and
  inspect suspect frames or compare two recordings.

## 0.1.2

The first release of vidtk, an open-source tool for making software demos from a script.
Vidtk runs the software, records the interaction, and checks the resulting video.
It grew out of [FDU’s terminal demo tooling](https://github.com/jlevy/fdu).

### Features

- **Terminal demos.** Run actual CLI and TUI commands in an asciinema session, preserve
  their output timing, and render a lossless master for frame-by-frame verification.
  Set the terminal fonts, colors, and line height in the scenario.
- **Web demos.** Drive a real Chrome page from a scenario with named targets and
  readiness waits. The GUI pipeline supports captions, chapters, zoom, and cursor
  effects. Its checks cover input, waits, visible loading, frame changes, and delivery.
  Replay a take on the local preview server and check the visible text for machine names
  and paths.
- **Native macOS windows.** Record a WebKit UI in vidtk’s Swift host or a compatible
  application’s host. Choose a window capture with an optional title bar or use WebKit
  snapshots. Vidtk builds the stock host into the user cache on first use and checks that
  the take requested no macOS privacy permission.
- **Delivery.** Export MP4, GIF, animated WebP, AV1 WebM, and still PNG. Set format,
  size, shape, and duration explicitly or use a preset.
  Size and duration budgets report what to adjust.
  Receipts record the scenario commit and artifact hashes.
- **README embeds.** Prepare a content-addressed delivery set with a manifest, create a
  README embed, and check that the declared files match locally or on the host.
- **CLI and integration.** Run `npx vidtk-cli@0.1.2` or build from a pinned submodule.
  Use `vidtk doctor` to check dependencies, `--dry-run` to check a scenario, and
  `vidtk settings` to inspect resolved values.
  Scenarios can be YAML files or Markdown front matter with a published schema for
  editor support.

### Guidelines and content

- Install the packaged agent skill with `vidtk skill install`. The skill points to the
  CLI help and the shipped guides for encoding and publishing a demo.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
