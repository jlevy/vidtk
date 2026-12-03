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

A stall counts the frames it missed.
After a block, the screencast delivers the late frame bunched with the next one, and
`late1`, `late2`, and `late4` count the two together, missing the frames each block
held and not one more; in `stall-fast` the frame after the stall came 10 ms after the one
before, on a refresh of its own, and the stall keeps its size.
A block that holds the display past the still window is still a stall: `stall4-long`,
whose page helper drew no frame through it, `stall6-long`, with no page log, by its
length, and `fill-stall`, a bar that fills rather than slides, each step beside the
cells the last one filled.
A gap while the page is still is not a stall: `pause`’s two slides are 120 ms apart with
the page helper’s log quiet between them, `still-gap`’s are 400 ms apart, and pacing
counts no frame missed.
`pause-late-log`’s log starts 5 ms into the gap and says nothing of its start, so the
gap reads as a stall, as it does with no log.
A page that changes what it does not show never reads quiet: `pause-busy`’s 200 ms pause
is longer than a stall may hold.
`block-pause` draws a loading message and, 120 ms later, the results over it, each in
one frame: with no motion on either side, the wait is no stall, though the blocked page
logged no frames for the end of it.
Nor is the pause between two keys: `typing` judges each key’s response on its own, and
`typing-stall` still finds the frame one of them missed; `typing-slow`’s keys are 150
ms apart, each redrawing what the last drew, and its transition is the first key’s
response, the other four later changes.
`pause-key`’s page never reads quiet or still, so its gap holds, and the key sent in it
ends the transition there.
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
late1: the slide, blocked for 1 frame, its next frame late and bunched
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 9 changes over 150 ms, longest stall 47 ms, 1 frame missed, hitch 111 ms/s, dropped 11.1% worst, 11.1% p95
late2: the slide, blocked for 2 frames, its next frame late and bunched
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 8 changes over 150 ms, longest stall 64 ms, 2 frames missed, hitch 222 ms/s, dropped 22.2% worst, 22.2% p95
late4: the slide, blocked for 4 frames, its next frame late and bunched
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 6 changes over 150 ms, longest stall 97 ms, 4 frames missed, hitch 444 ms/s, dropped 44.4% worst, 44.4% p95
stall-fast: the stall, the frame after it 10 ms after the one before, on time for its refresh
  frames after the first input: first change 33 ms, settle 177 ms
  pacing: 8 changes over 143 ms, longest stall 50 ms, 2 frames missed, hitch 233 ms/s, dropped 22.2% worst, 22.2% p95
clean-page: the slide, with the page helper’s log
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
stall4-long: the slide, blocked for 4 frames and held 100.3 ms, with the page helper’s log
  frames after the first input: first change 33 ms, settle 187 ms
  pacing: 6 changes over 153 ms, longest stall 100 ms, 4 frames missed, hitch 435 ms/s, dropped 44.4% worst, 44.4% p95
stall6-long: a slide of 14 frames, blocked for 6, with no page log
  frames after the first input: first change 33 ms, settle 250 ms
  pacing: 8 changes over 217 ms, longest stall 117 ms, 6 frames missed, hitch 462 ms/s, dropped 46.2% worst, 46.2% p95
pause: two slides 120 ms apart, the page helper’s log quiet between them
  frames after the first input: first change 33 ms, settle 287 ms
  pacing: 10 changes over 133 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
pause-busy: two slides 200 ms apart, the page helper’s log changing throughout
  frames after the first input: first change 33 ms, settle 367 ms
  pacing: 10 changes over 133 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
pause-key: the pause, a key sent in it, the page changing throughout and never still
  frames after the first input: first change 33 ms, settle 100 ms
  pacing: 5 changes over 67 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
  5 later changes after the transition
pause-late-log: the pause, the page helper’s log starting 5 ms into it
  frames after the first input: first change 33 ms, settle 287 ms
  pacing: 10 changes over 253 ms, longest stall 120 ms, 6 frames missed, hitch 395 ms/s, dropped 40% worst, 40% p95
block-pause: a loading message, and 120 ms later the results over it, the page blocked for 60
  frames after the first input: first change 33 ms, settle 153 ms
fill: a progress bar fills for 10 frames, with the page helper’s log
  frames after the first input: first change 33 ms, settle 183 ms
  pacing: 10 changes over 150 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
fill-stall: the fill, blocked for 4 frames and held 100.3 ms, with the page helper’s log
  frames after the first input: first change 33 ms, settle 187 ms
  pacing: 6 changes over 153 ms, longest stall 100 ms, 4 frames missed, hitch 435 ms/s, dropped 44.4% worst, 44.4% p95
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
typing: 5 keys 55 ms apart, each drawing its glyph and then a row of results
  frames after the first input: first change 17 ms, settle 253 ms
  pacing: 10 changes over 83 ms, longest stall 0 ms, 0 frames missed, hitch 0 ms/s, dropped 0% worst, 0% p95
typing-stall: the typing, with the third key’s row of results drawn a frame late
  frames after the first input: first change 17 ms, settle 253 ms
  pacing: 10 changes over 100 ms, longest stall 33 ms, 1 frame missed, hitch 167 ms/s, dropped 16.7% worst, 16.7% p95
typing-slow: 5 keys 150 ms apart, each redrawing the results, the page changing throughout
  frames after the first input: first change 17 ms, settle 17 ms
  4 later changes after the transition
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
      "longest_stall_frames": 2,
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
measure-fixtures: no fixture named nonesuch; the fixtures are clean, stall, late1, late2, late4, stall-fast, clean-page, stall4-long, stall6-long, pause, pause-busy, pause-key, pause-late-log, block-pause, fill, fill-stall, flash, blank, latency, slow-settle, still-gap, typing, typing-stall, typing-slow, fade, fade-stall
? 2
```
