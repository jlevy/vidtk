- Added first-class `warmup:` support to GUI scenarios (`warmup: true`, an explicit step
  list, or `{ steps, reload, timeout }`) to run off-camera interactions in the live
  filming browser or `WKWebView` window before the camera starts, then cleanly reload
  `url` (with `reload: true`, the default) while keeping server caches, HTTP cache, lazy
  bundles, JIT, and fonts warm.
- Fixed dropped keystroke badges on macOS `WKWebView` when 1 ms `event.timeStamp`
  quantization placed a `keydown` slightly before `step.t`: filmed `input` and `sent`
  track records now carry explicit `step` ownership, with clock-slack fallback for older
  tracks.
- Raised `vidtk-macos-host` `FrameWriter` pending-frame backpressure budget from 8
  frames / 256 MB to 32 frames / 512 MB so 60 fps 2x Retina smooth scrolls absorb
  transient JPEG encoding spikes without failing mid-take.
- Refined studio stage defaults to clean neutral gray/white/black (dropping default blue
  accents and held-key blue borders), balanced callout body typography and keycap sizes,
  added optional `stage.accent`, `callout.wordmark`, `callout.image` / `image_height`,
  and `stage.title_bar_mark` / `title_bar_mark_height` for app-specific branding in
  scenario config, plus cubic-eased callout fades and brisker studio keystroke badge
  fades.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
