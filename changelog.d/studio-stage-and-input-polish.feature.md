- Added a `studio` GUI stage style (`stage.style`, `stage.backdrop`, `stage.padding`,
  selective `stage.captions`/`badges`/`chapters`/`title` toggles, and
  `stage.cursor_idle_seconds`) with layered window framing, an unscaled 1×
  native-proportioned cursor that auto-hides when idle and dips on click, floating
  frosted keystroke and caption pills, and clean badge fade-out before `hold_end`.
- Added held-key support (`key: { hold: Shift, seconds: ... }`) including standalone
  `Shift` delivery on both Chrome and the macOS WKWebView host, plus configurable smooth
  cubic-eased scrolling (`scroll.duration` and `scroll.move_pointer`).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
