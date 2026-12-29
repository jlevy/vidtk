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

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
