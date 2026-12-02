# Changelog

## 0.1.0

First release of vidtk, extracted from fdu’s `cli-animate`.

- Terminal demos: `take` runs a scripted session for real under asciinema, `render`
  captures it frame by frame in headless Chrome into a lossless master, `verify` checks
  every frame against the recording, and `make` runs it all and delivers a web MP4 and
  a GIF only when the check passes.
- Zero install: `npx vidtk@0.1.0` works from a read-only npm cache; the stage fonts are
  fetched into the user cache on first use.
- Chrome is driven over the DevTools Protocol directly, with no browser-automation
  dependency.
- Receipts record provenance (vidtk’s version, the scenario’s commit and dirty state,
  and SHA-256 digests) and no absolute path.
- Scenario commands see only an allowlisted environment, plus `env` and `pass_env`.
- `vidtk skill install` installs the agent skill for a project or a user.
- Every capture and encoding value is a setting, set by flag (`--set`), scenario, or
  default in that order; `vidtk settings` and `--dry-run` show each value and its
  source, and receipts record them.
  The [encoding guide](docs/guide/encoding.md) covers how to choose each one.
- Animated WebP delivery (`--webp`, `--profile webp`), and a still PNG (`--still`) for
  reduced motion and fallbacks.
- Size budgets: `--max-bytes` warns when a delivery is over and names what to lower.
- Terminal font family, line height, and colour theme are settable.
- Publishing a demo to a README, on any host: `vidtk prepare` copies the deliveries to
  a content-addressed set with a manifest and prints the commands that publish it;
  `vidtk check <base-url>` reads the set back, all or none, by size and SHA-256;
  `vidtk embed --write` writes the README’s `<picture>` embed and a declaration;
  `--url` gives a file its own URL, for a host such as GitHub’s attachments that names
  each upload itself;
  `vidtk check` holds the README to the declarations offline, for a repository’s lint;
  and `vidtk referenced --unreferenced` lists old sets to prune. vidtk runs no host’s
  commands. See [Publishing a Demo](README.md#publishing-a-demo).
- `vidtk guide` prints the guides shipped with the package: `github` covers publishing
  to a GitHub README with `gh`, and `encoding` every setting.
- `vidtk doctor` reports whether the optional `gh` is installed and signed in.
- Channel profiles: `--channel <name>`, or `channel:` in a scenario, applies the
  deliveries and values one place needs, for a GitHub README, a docs site, npm, PyPI, a
  landing page, X, LinkedIn, YouTube, Bluesky, Slack, Discord, release notes, or
  slides. A flag beats the file, which beats the channel, which beats the default;
  `vidtk settings` shows `channel:<name>` as a value’s source.
  `vidtk channels` lists them, and `vidtk guide <channel>` says how to host and embed
  each, with its platform limits, their sources, and what is not yet verified.
- AV1 in WebM delivery (`--webm`, `--profile webm`), for a page you host; `vidtk doctor`
  reports whether ffmpeg has SVT-AV1. Receipts record each video stream’s RFC 6381
  `codecs` string for a `<source type>`.
- Length and shape limits (`limits.max_seconds`, `limits.aspect`): like a size budget,
  a video outside them is still made, with a warning that names what to change.
- `vidtk doctor` takes the Node.js version it requires from `package.json`.
- The agent skill points at the CLI’s own documentation (`--help`, `vidtk channels`,
  `vidtk guide`) instead of restating it.
- GUI scenarios: `video.backend: chrome` or `macos` takes gui-demo’s verbs (hover,
  click, type, key, scroll, wait, hold, caption, chapter, zoom) over a target map of
  named selectors and readiness waits. The window, pointer, captions, zoom, camera,
  waits, hygiene rules, and check thresholds are settings like every other.
  `take --dry-run` and `make --dry-run` check a GUI scenario from its file alone.
- Web GUIs in Chrome: `make`, `take`, `render`, `verify`, and `serve` run a
  `video.backend: chrome` scenario. The take starts the scenario's server, drives the
  page with trusted input along a modelled pointer path, and films it with the
  screencast camera or, with `video.camera.name: stepped`, frame by frame on a virtual
  clock. The stage draws the cursor, ripples, key badges, captions, chapters, and zoom
  over the footage, and `verify` runs nine checks (waits, input, holds, loading,
  frames, cursor, captions, hygiene, delivery), each threshold a setting.
  `audit` lists what a take waited on, step by step: busy states shown and requests made
  again.
  `examples/chrome/` is a complete example.
- A scenario can be a Markdown file whose YAML front matter is the scenario.
- `vidtk schema` prints the scenario JSON Schema, also shipped as
  `schemas/scenario.schema.json` for editors.
- The master and web MP4 now carry their colour primaries and transfer in the stream;
  with ffmpeg 7.1 they were left unknown.
- Every YAML document is parsed with one set of options; a duplicate key and a leftover
  merge conflict marker are errors that say so.
- `vidtk doctor` checks for Swift on macOS: the macOS backend builds its host from the
  package's sources on first use, into the user cache.
- Web GUIs in a native macOS window: `video.backend: macos` runs the same scenarios,
  target maps, and checks in a WKWebView in vidtk's own Swift host, which never takes
  focus and drops a person's input. The window camera films the window through
  ScreenCaptureKit with no Screen Recording grant, optionally with its title bar
  (`video.camera.frame`); the snapshot camera is the fallback. Frames are filmed at the
  display's scale and resampled to `video.scale`, and the receipt records both.
  `macos.host` names an app's own host instead. Every macOS take ends with a check of
  macOS's privacy log that fails it if the take asked for a privacy permission.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
