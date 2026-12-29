# Changelog

## 0.3.0

Studio-framed GUI demos with declarative callouts and optional branding, off-camera
browser warmup, single-command re-rendering with `vidtk make --from`, self-describing
`.vidtk.*` scenarios (`format: vidtk/v1.0`), macOS capture fixes, and terminal
`--idle-limit`.

### Features

- Added `ambient:` selectors to GUI target maps (`targets.yaml`), allowing live
  telemetry widgets (such as network activity meters, clocks, or tickers) to animate
  continuously without blocking `wait.still_frames` readiness checks.
- Added `--from <recording>` to `vidtk make` to re-render, deliver all configured
  profiles, and re-verify an existing GUI take or terminal cast without filming again,
  and enabled `--settings <file>` on `vidtk render <take>` and `vidtk serve <take>` for
  fast stage restyling and live preview.
- Added a `studio` GUI stage style (`stage.style: studio`, `stage.backdrop`,
  `stage.padding`, selective `stage.captions`/`badges`/`callouts`/`chapters`/`title`
  toggles, and `stage.cursor_idle_seconds`) with clean neutral monochrome defaults,
  layered window framing, an unscaled 1× auto-hiding cursor with tactile click
  press-dips, floating frosted keycaps and caption pills, and optional branding via
  `stage.accent` and `stage.title_bar_mark` / `stage.title_bar_mark_height`.
- Added configurable keystroke badge placement, scale, and corner radius
  (`stage.badges_position` defaulting to `bottom-left`, `stage.badges_size`, and
  `stage.badges_radius`), plus declarative fade-in/fade-out `callout:` panes and drop-in
  title cards (`glass`, `light-glass`, `backdrop`, `scrim`, and `solid` surfaces,
  `image`/`image_height`, `eyebrow`, small-caps `wordmark`, `title`, `body`, cubic-eased
  fades, step-scoped/timed/persistent lifecycles, and `stage.callout_position`
  defaulting to `lower-right`).
- Added held-key input (`key: { hold: Shift, seconds: ... }`) including standalone
  `Shift` delivery on Chrome and the macOS `WKWebView` host, plus smooth cubic-eased
  scrolling (`scroll.duration` and `scroll.move_pointer`).
- Added first-class off-camera browser `warmup:` support to GUI scenarios
  (`warmup: true`, an explicit step list, or `{ steps, reload, timeout }`, plus
  `--no-warmup` on `vidtk take` and `vidtk make`) to warm server caches, HTTP caches,
  lazy bundles, JIT, and fonts in the live browser or `WKWebView` window before frame 0
  while keeping warmup actions out of `track.jsonl`.
- Added compound scenario suffix support in output stem derivation: naming scripts
  `*.vidtk.md` (with YAML front matter and optional Markdown notes) or `*.vidtk.yaml`
  makes them readily identifiable as video scripts while still writing clean stems
  (`demo.vidtk.md` delivers `demo.mp4` and `demo.take`).
- Added an optional top-level `format: vidtk/v1.0` field to terminal and GUI scenario
  schemas, checked before strict schema parsing so future format versions report an
  actionable upgrade message and enable forward migration.
- Add an optional `--idle-limit` for terminal videos, while keeping the original
  recording and command timings.

### Fixes

- `vidtk take` and `vidtk verify` now fail when a filmed camera captures zero frames
  (for example when macOS ScreenCaptureKit films while the display is asleep or locked)
  instead of passing a blank transparent render.
- Fixed dropped keystroke badges on macOS `WKWebView` when 1 ms `event.timeStamp`
  quantization placed a `keydown` slightly before `step.t`: filmed `input` and `sent`
  track records now carry explicit `step` ownership (used by composition, cursor
  verification, and frame auditing), with clock-slack fallback for older tracks.
- Raised `vidtk-macos-host` `FrameWriter` pending-frame backpressure defaults from 8
  frames / 256 MB to 32 frames / 512 MB so 60 fps 2× Retina smooth scrolls absorb
  transient JPEG encoding spikes without failing mid-take.

### Guidelines and content

- The terminal demo runs vidtk with one `npx` command.
- The README shows a terminal demo made with vidtk and includes both scenarios to
  reproduce it.
- The README demo prints and records its own YAML scenario.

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
