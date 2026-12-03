- `vidtk doctor` checks for Swift on macOS: the macOS backend builds its host from the
  package’s sources on first use, into the user cache.
  Interrupting a take stops a first-use build or a host waiting to open.
  If Swift fails, vidtk reports the compiler error even if build files remain.
- Web GUIs in a native macOS window: `video.backend: macos` runs the same scenarios,
  target maps, and checks in a WKWebView in vidtk’s own Swift host, which never takes
  focus and drops a person’s input.
  The window camera films the window through ScreenCaptureKit with no Screen Recording
  grant, optionally with its title bar (`video.camera.frame`); the snapshot camera is
  the fallback. Frames are filmed at the display’s scale and resampled to `video.scale`,
  and the receipt records both.
  `macos.host` names an app’s own host instead.
  Every macOS take ends with a check of macOS’s privacy log that fails it if the take
  asked for a privacy permission.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
