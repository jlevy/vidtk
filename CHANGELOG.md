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
  The [encoding guide](docs/encoding-guide.md) covers how to choose each one.
- Animated WebP delivery (`--webp`, `--profile webp`), and a still PNG (`--still`) for
  reduced motion and fallbacks; the encoding guide covers delivering to a README.
- Size budgets: `--max-bytes` warns when a delivery is over and names what to lower.
- Terminal font family, line height, and colour theme are settable.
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

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
