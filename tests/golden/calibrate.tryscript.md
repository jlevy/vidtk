---
sandbox: ../fixtures/calibration
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk calibrate

`vidtk calibrate` films the calibration stage (`stage/calibrate.html`) through a backend’s
camera, reads what each kept frame says about itself (its frame id and draw time in two
barcode rows, a colour bar, and an input marker), and compares that with the page’s own
record of what it drew, which the take holds as `page-record.json`. The profile it writes
scores how near the capture came to the page on each dimension, from 0 to 100, says what a
profile of this camera can resolve, and names the likely causes of anything below good.

This session measures the committed fixture, the two-frame hitch’s step from the first run
of a real Chrome screencast profile, its frames trimmed to the half second around the
hitch and stored at the analysis size, so it runs with no Chrome and no ffmpeg.
`docs/development.md` says how `scripts/calibration-fixture.ts` made it.

# Test: the options

```console
$ vidtk calibrate --help
Usage: vidtk calibrate [options]

film a page of known motion through a backend’s camera and write the camera’s
profile

Options:
  --backend <name>         the backend to calibrate (choices: "chrome", "macos",
                           "terminal", default: "chrome")
  --out <dir>              where the runs and calibration.json go (default:
                           out/calibrate/<backend>)
  --repeats <n>            runs to take; their spread is the noise floor
                           (default: 3)
  --from <dir>             measure the runs already in a calibration directory,
                           filming none
  --no-overhead            skip the camera-off takes that measure the camera’s
                           cost to the page
  --chrome <path>          Chrome executable (default: CHROME_PATH, then the
                           usual install places)
  --min-quality <score>    fail (exit 1) when the profile scores under this: 0
                           to 100, a grade, or <dimension>=either; repeatable
                           (default: [])
  --compare <profiles...>  compare two calibration.json files score by score
                           against their noise, filming nothing
  -h, --help               display help for command

The profile scores each dimension (delivery, timing, pacing, controls, fidelity, overhead,
stability) from 0 to 100 by how near the capture came to what the page drew.
Exit status: 0 when a profile was written, 1 when no run could be filmed or measured or
the profile scored under --min-quality, 2 on a usage error.
`vidtk audit <take> --calibration <dir>/calibration.json` reads metrics against it.
? 0
```

# Test: a profile from the fixture’s run

The camera delivered every page frame in the window, each about 23 ms after the page drew
it and within half a frame of that.
The frame analysers counted the two-frame hitch at its size: the camera delivered its late
frame 58.8 ms after the one before and the next 10.1 ms after that, and they count the two
frames over their span.
The run has no shortfall, so the profile grades excellent; the one cause is that a single
run has no noise floor.

```console
$ vidtk calibrate --from .
measuring run 1
chrome calibration, screencast-jpeg-q90 camera, 1 of 1 runs measured at 1200x820, scale 2; Chrome/152.0.7977.83
Excellent (100): trust stalls of 1+ frames; latency to ±4 ms.

What this calibration can measure:
  latency          to ±4 ms: capture times at p95, plus the runs' spread
  stalls           of 1+ frames: the camera alone made none
  missed frames    any: the camera alone made none look missed
  dropped          above 0.0% in a 1000 ms window, hitch above 0.0 ms/s
  1-frame flashes  not measured
  layout shifts    not measured
  transitions      not measured
  refresh          59.9 Hz (16.70 ms a frame)

Quality: 100 of 100 (excellent), 0 short of a capture identical to what was drawn
  dimension  score spread  grade      measured
  delivery   100.0         excellent  100.0% of the page's frames; 100.0% in holds, 100.0% at steps
  timing     100.0         excellent  p95 4.3 ms from the median delay of 23.4 ms
  pacing     100.0         excellent  intervals off by 0.10 frames on average
  controls   100.0         excellent  1 of 1 measured near their size
  fidelity   100.0         excellent  100.0% of frames read

Controls: the size injected, the size the page drew where it differed, and what each run measured:
  hitch2   2 frames injected; measured 2; score 100

Causes and remedies:
  stability: one run has no noise floor
    try: take two or more repeats (--repeats 3)

wrote calibration.json
? 0
```

# Test: the profile’s fields

`expected_interval_ms` is what `vidtk audit --calibration` judges pacing against, and
`resolution` what it reads metrics against.
The hitch control holds what the frame analysers measured beside the size the display gap
gives, and its score from the two.

```console
$ vidtk --json calibrate --from . 2>/dev/null | node -e 'const p = JSON.parse(require("fs").readFileSync(0)); const { calibration_version, expected_interval_ms, summary } = p; const { score, grade } = p.quality; console.log(JSON.stringify({ calibration_version, expected_interval_ms, score, grade })); console.log(summary); console.log(JSON.stringify(p.resolution.missed_in_window[2])); const { kind, expected, measured, camera_measured, score: s } = p.runs[0].controls[0]; console.log(JSON.stringify({ kind, expected, measured, camera_measured, score: s }))'
{"calibration_version":2,"expected_interval_ms":16.7,"score":100,"grade":"excellent"}
Excellent (100): trust stalls of 1+ frames; latency to ±4 ms.
{"slots":16,"missed":0}
{"kind":"hitch","expected":2,"measured":2,"camera_measured":2,"score":1}
? 0
```

# Test: a minimum quality

The profile is still written and printed; a score under the minimum, or a dimension the
profile did not score, such as the camera’s overhead the fixture never measured, makes the
exit status 1, and the last line says which.

```console
$ vidtk calibrate --from . --min-quality overhead=fair > report.txt
measuring run 1
? 1
```

```console
$ tail -1 report.txt
below minimum: overhead not scored, under the minimum of 85
? 0
```

```console
$ vidtk calibrate --from . --min-quality fair --min-quality delivery=excellent > report.txt
measuring run 1
? 0
```

```console
$ vidtk calibrate --from . --min-quality great
✗ error: --min-quality great: expected a score out of 100, a grade (excellent, good, fair, poor), or <dimension>=either
? 2
```

# Test: two profiles compared

`--compare` reads two profiles, such as those taken before and after a measurement run,
and grades each score’s change against the larger of their noise floors: steady, drifted,
or changed.
A profile of one run has no spread, so its floor is one point.

```console
$ cp calibration.json before.json && vidtk calibrate --compare before.json calibration.json
before.json to calibration.json: steady
  overall    100.0 to 100.0  noise ±1.0  steady
  delivery   100.0 to 100.0  noise ±1.0  steady
  timing     100.0 to 100.0  noise ±1.0  steady
  pacing     100.0 to 100.0  noise ±1.0  steady
  controls   100.0 to 100.0  noise ±1.0  steady
  fidelity   100.0 to 100.0  noise ±1.0  steady
? 0
```

# Test: a directory with no runs is a usage error

```console
$ vidtk calibrate --from run-1.take
✗ error: run-1.take holds no calibration runs (run-<n>.take)
? 2
```
