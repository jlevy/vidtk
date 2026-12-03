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
record of what it drew. The profile it writes says what the camera delivers, how well it
times it, whether it catches the hitches, layout shift, and flash the page makes on cue,
and how small a metric it can resolve.

This session measures the committed fixture, one real Chrome screencast step (the
two-frame hitch and the hold after it) with its frames stored at the analysis size, so it
runs with no Chrome and no ffmpeg.
`scripts/calibration-fixture.ts` made it.

# Test: the options

```console
$ vidtk calibrate --help
Usage: vidtk calibrate [options]

film a page of known motion through a backend’s camera and write the camera’s
profile

Options:
  --backend <name>  the backend to calibrate (choices: "chrome", "macos",
                    "terminal", default: "chrome")
  --out <dir>       where the runs and calibration.json go (default:
                    out/calibrate/<backend>)
  --repeats <n>     runs to take; their spread is the noise floor (default: 3)
  --from <dir>      measure the runs already in a calibration directory, filming
                    none
  --no-overhead     skip the camera-off takes that measure the camera’s cost to
                    the page
  --chrome <path>   Chrome executable (default: CHROME_PATH, then the usual
                    install places)
  -h, --help        display help for command

Exit status: 0 when the camera passed, 1 when it missed a control or fell below a floor.
`vidtk audit <take> --calibration <dir>/calibration.json` reads metrics against it.
? 0
```

# Test: a profile from the fixture’s run

The hold delivered every page frame; each frame reached the camera about 26 ms after the
page drew it.
The one input is the hitch’s own key, whose marker frame is the blocked one, so no
input-to-frame time is measured.

```console
$ vidtk calibrate --from .
measuring run 1
wrote calibration.json
chrome calibration, screencast-jpeg-q90 camera, 1 runs at 1200x820, scale 2
  refresh          59.9 Hz (16.70 ms a frame)
  holds            delivered 100.0%, longest miss 0 frames, worst window 0.0% dropped
  boundaries       delivered 100.0%, longest miss 0 frames
  repeats          0 repeated, 0 partial
  timestamp error  median 26.1 ms, p95 28.3 ms, max 28.7 ms
  input to frame   median ?, max ?
  fidelity         100.0% read; luma margin at least 95.0; colour distance at most 1.4
  controls         hitch2 1/1
  overhead         not measured: no camera-off takes
  resolution       latency 2.2 ms, stall 0 frames, hitch 0.0 ms/s, dropped 0.0%
calibrated calibration.json
? 0
```

# Test: the profile’s fields

`expected_interval_ms` is what `vidtk audit --calibration` judges pacing against.
The hitch control holds what the frame analysers measured beside the size the display gap
gives.

```console
$ vidtk --json calibrate --from . | node -e 'const p = JSON.parse(require("fs").readFileSync(0)); const { kind, calibration_version, expected_interval_ms, floors, verdict } = p; console.log(JSON.stringify({ kind, calibration_version, expected_interval_ms, floors, verdict })); const { kind: k, expected, measured, camera_measured, note } = p.runs[0].controls[0]; console.log(JSON.stringify({ k, expected, measured, camera_measured, note }))'
{"kind":"vidtk.calibration","calibration_version":1,"expected_interval_ms":16.7,"floors":{"delivered_pct":90,"readable_pct":99},"verdict":{"ok":true,"reasons":[]}}
{"k":"hitch","expected":2,"measured":2,"camera_measured":2,"note":"a stall of 53.8 ms; the page saw 49.9 ms between its frames"}
? 0
```

# Test: a directory with no runs is a usage error

```console
$ vidtk calibrate --from run-1.take
✗ error: run-1.take holds no calibration runs (run-<n>.take)
? 2
```
