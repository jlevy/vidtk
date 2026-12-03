- `vidtk calibrate --backend chrome|macos|terminal` films a page of known motion through
  a backend’s camera and writes the camera’s profile, `calibration.json`. The profile
  scores how near the capture came to what the page drew, from 0 to 100 on each
  dimension (delivery, timing, pacing, the positive controls’ measured sizes, fidelity,
  overhead, stability) and overall, with a grade from each score.
  It says first what a profile of the camera can resolve (latency, stalls, missed frames
  and drop rates, one-frame flashes, layout shifts) and names the likely cause of any
  dimension below good with what to try.
  It exits 0 whenever it writes a profile; `--min-quality` exits 1 under a score or
  grade, and `--compare before.json after.json` grades each score’s change as steady,
  drifted, or changed against the profiles’ noise.
- `vidtk audit --calibration <file>` judges pacing at the calibrated refresh rate, shows
  the profile’s score and weak dimensions, reads a metric the camera could make on its
  own as “below resolution”, and refuses a profile of another backend or camera.
- `vidtk audit` measures takes of PNG frames, which ffmpeg’s warnings about them stopped
  with ENOBUFS.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
