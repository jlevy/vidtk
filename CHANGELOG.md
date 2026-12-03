# Changelog

## 0.1.1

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
- **CLI and integration.** Run `npx vidtk-cli@0.1.1` or build from a pinned submodule.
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
