---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk frame measurement

`vidtk audit` measures a GUI take’s frames step by step: input to first change, settle,
pacing while content changes, flashes, and blank frames.
Each analyser is proved on a synthetic sequence with its defect beside a clean control
(`scripts/measure-fixtures.ts`), made in code so this session needs no ffmpeg.
The lines are the ones `vidtk audit` prints under a step.

# Test: each defect trips its analyser, and the clean control trips none

A gap while the page is still is not a stall: `still-gap`’s two slides are 400 ms apart,
and pacing counts no frame missed because its pruned repeats account for the held page.
When activity resumes after an unexplained long gap, `unexplained-gap` reports its final
observed change as an unconfirmed settle and leaves pacing incomplete.
Nor is the pause between two keys: `typing` judges each key’s response on its own, and
`typing-stall` still finds the frame one of them missed.
A fade moves most frames by no more than the change threshold, so `fade` finds its first
change against the frame before the input and its settle against its final frame, and
counts every frame between as a change.

```console
$ measure-fixtures
clean: a bar slides for 10 frames from 33 ms after the input, at 60 Hz
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
stall: the slide, with 2 frames in its middle never delivered
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 8 changes over 150 ms, longest stall 50 ms, 2 frames missed, hitch 222 ms/s, dropped 22.2% worst, 22.2% p95
flash: the slide, with a box drawn for one frame elsewhere on the page
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
  flash at 100 ms for 17 ms (1 frame) in 44,30 16x8
blank: the slide, with one frame in its middle drawn blank
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
  blank at 117 ms for 17 ms (1 frame), value 240
latency: the slide, starting 150 ms after the input
  frames after the first input: first change 150 ms, settle 300 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
slow-settle: a slower slide of 36 frames
  frames after the first input: first change 33 ms, settle 617 ms
  pacing: 36 changes over 583 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
still-gap: two slides 400 ms apart, the page still and its 24 repeats pruned between them
  frames after the first input: first change 33 ms, settle 567 ms
  pacing: 10 changes over 133 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
unexplained-gap: the slide resumes after a 250 ms gap with no input or observed repeats
  frames after the first input: first change 17 ms, settle 400 ms (unconfirmed)
  pacing: incomplete; 1 unexplained gap between display changes (longest 250 ms)
typing: 5 keys 55 ms apart, each drawing its glyph and then a row of results
  frames after the first input: first change 17 ms, settle 253 ms
  pacing: 10 changes over 83 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
typing-stall: the typing, with the third key’s row of results drawn a frame late
  frames after the first input: first change 17 ms, settle 253 ms
  pacing: 10 changes over 100 ms, longest stall 33 ms, 1 frame missed, hitch 167 ms/s, dropped 16.7% worst, 16.7% p95
fade: the page dims over 30 frames with ease-in-out, by at most 5 levels a frame
  frames after the first input: first change 117 ms, settle 433 ms
  pacing: 20 changes over 317 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
fade-stall: the fade, with 2 frames in its middle never delivered
  frames after the first input: first change 117 ms, settle 433 ms
  pacing: 18 changes over 317 ms, longest stall 50 ms, 2 frames missed, hitch 105 ms/s, dropped 10.5% worst, 10.5% p95
? 0
```

# Test: a step’s metrics, field by field

This is a step as `metrics.json` holds it.

```console
$ measure-fixtures --json stall
{
  "stall": {
    "step": 0,
    "label": "the slide, with 2 frames in its middle never delivered",
    "anchor": "input",
    "anchor_ms": 1000,
    "window_ms": 283.3,
    "region": null,
    "frames": 8,
    "repeats": 0,
    "changes": 8,
    "first_change_ms": 33.3,
    "settle_ms": 183.3,
    "settled": true,
    "unexplained_gaps_ms": [],
    "page": null,
    "pacing": {
      "runs": 1,
      "motion_ms": 150,
      "intervals_ms": [
        16.7,
        16.7,
        16.7,
        50,
        16.7,
        16.7,
        16.7
      ],
      "longest_stall_ms": 50,
      "missed_frames": 2,
      "hitch_ms_per_s": 222.2,
      "dropped_pct": {
        "worst": 22.2,
        "p95": 22.2
      }
    },
    "flashes": [],
    "blanks": [],
    "later_changes": 0
  }
}
? 0
```

# Test: an unknown fixture is a usage error

```console
$ measure-fixtures nonesuch 2>&1
measure-fixtures: no fixture named nonesuch; the fixtures are clean, stall, flash, blank, latency, slow-settle, still-gap, unexplained-gap, typing, typing-stall, fade, fade-stall
? 2
```

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
