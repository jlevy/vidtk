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

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
