- Added configurable GUI keystroke badge placement, prominence, and corner radius
  (`stage.badges_position`, `stage.badges_size` `small`/`medium`/`large`/`xlarge`, and
  `stage.badges_radius`, such as `bottom-center` with `large` for prominent lower-middle
  keycaps).
- Added the optional declarative `callout:` GUI step primitive and stage defaults
  (`stage.callouts`, `stage.callout_position`, `stage.callout_surface`,
  `stage.callout_size`, `stage.callout_radius` defaulting to square `0`, and
  `stage.callout_fade`) for prominent fade-in/fade-out translucent frosted callout panes
  (`glass`, `light-glass`), clean-background full-stage drop-in title cards
  (`backdrop`), overlaid blurred-scrim titles (`scrim`), and solid cards (`solid`), with
  step-scoped, timed (`seconds`), or multi-step (`persist: true` + `callout: out`)
  lifecycles.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
