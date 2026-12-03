- `vidtk audit` counts a stall by the frames it missed: a frame the camera delivered
  late counts with the frame after it, so a stall no longer reads a frame long, and a
  stall that held the display long enough to look like a pause is counted as a stall
  while the motion goes on across it and the page’s own frames do not say it was quiet.
  `vidtk calibrate` sizes its hitch controls the same way.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
