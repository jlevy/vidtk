- `vidtk calibrate --backend chrome|macos|terminal` films a page of known motion through
  a backend’s camera and writes the camera’s profile, `calibration.json`: the refresh
  rate it saw, the frames it delivered, missed, and repeated, its timestamp error, input
  to first frame, whether the frame analysers find hitches, a layout shift, and a flash
  on cue, and the noise floor over repeats.
  It exits 1, with the reasons, when a control is missed or the camera falls below a
  floor.
- `vidtk audit --calibration <file>` judges pacing at the calibrated refresh rate and
  reads a metric within the camera’s noise as “below resolution”.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
