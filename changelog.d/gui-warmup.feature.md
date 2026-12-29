- Added first-class off-camera browser `warmup:` support to GUI scenarios
  (`warmup: true`, an explicit step list, or `{ steps, reload, timeout }`, plus
  `--no-warmup` on `vidtk take` and `vidtk make`) to warm server caches, HTTP caches,
  lazy bundles, JIT, and fonts in the live browser or `WKWebView` window before frame 0
  while keeping warmup actions out of `track.jsonl`.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
