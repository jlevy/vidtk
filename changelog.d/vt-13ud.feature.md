- `vidtk audit` measures each step of a GUI take from its frames: the time from the
  step’s first input to the first change and to the settle, frames missed while content
  moved, one-frame flashes, and blank frames.
  It prints them under each step and writes them into the take directory as
  `metrics.json`, which a retake replaces.
  The numbers are advisory, and no check fails on them; a take whose frames cannot be
  measured is still audited.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
