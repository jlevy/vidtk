# Research: Capture Calibration Profiles

**Date:** 2026-12-02 (last updated 2026-12-02)

**Author:** Claude (agent), for the vidtk maintainer

**Status:** Partial.
Chrome’s screencast and the terminal cast are measured on one loaded Mac.
The macOS window camera was stopped after one probe run, for a privacy request its own
audit flagged. An idle Mac and a Linux CI runner are still to be measured.

## Overview

Phase B of the
[UX measurement plan](../specs/active/plan-2026-12-02-ux-smoothness-measurement.md)
calibrates each backend’s camera before any frame metric is trusted.
`vidtk calibrate` films the calibration stage (`stage/calibrate.html`), reads every
captured frame’s barcode, colour bar, and input marker (`src/measure/barcode.ts`), and
compares them with the page’s own record of what it drew (`src/measure/calibration.ts`).
This note records the profiles measured on 2026-12-02 and the floors and defaults set
from them. The profiles themselves are in `evidence/`:

- [Chrome, profile A](evidence/capture-calibration-chrome-a-2026-12-02.json): 3 runs,
  the first set filmed;
- [Chrome, profile B](evidence/capture-calibration-chrome-b-2026-12-02.json): 3 runs,
  filmed 25 minutes later with `vidtk calibrate --backend chrome --repeats 3`;
- [terminal](evidence/capture-calibration-terminal-2026-12-02.json): 3 runs, with
  `vidtk calibrate --backend terminal --repeats 3`.

Profile A was filmed through the same code (`filmCalibration` in
`src/calibrate/film.ts`) before the command existed, and measured again with
`vidtk calibrate --from` once it did.

## The Machine

An Apple Silicon Mac (`darwin arm64`, 10 cores), with headless Chrome
`Chrome/152.0.7977.83`, asciinema 3.2.1, and Node v24.19.0. Other agents were working on
the machine throughout: the load average at each take was 9.9 to 15.7, as each run’s
`load` field records.
No measurement here describes an idle machine.

## Chrome Screencast

The calibration window is 1200 by 820 CSS pixels at scale 2, filmed as JPEG at quality
90, and read at a quarter of a CSS pixel (`ANALYSIS_SCALE`). Each run is one take of the
calibration scenario (13 steps, about 22 s) and one camera-off take of the page in
constant motion.

| Measure | Profile A (3 runs) | Profile B (3 runs) |
| --- | --- | --- |
| Refresh the barcode shows | 16.7 ms (59.9 Hz) | 16.7 ms (59.9 Hz) |
| Delivered during holds | 96.8, 98.6, 97.3% | 99.9, 99.0, 99.5% |
| Longest run of missed frames during holds | 17, 4, 5 | 1, 3, 2 |
| Worst 1 s window, frames dropped | 28.3, 15.0, 15.0% | 1.7, 6.7, 5.0% |
| Delivered at step boundaries | 97.3 to 100% | 97.5 to 100% |
| Repeated or partial frames | 0 | 0 |
| Timestamp error, median | 23.7, 23.4, 27.9 ms | 25.1, 27.8, 25.3 ms |
| Timestamp error, p95 | 39.8, 26.3, 44.4 ms | 26.0, 43.7, 29.3 ms |
| Timestamp error, max | 52.2, 67.3, 84.7 ms | 57.7, 60.3, 80.5 ms |
| Input to first frame, median | 23.2 to 28.1 ms | 23.9 to 27.5 ms |
| Frames read | 100% | 100% |
| Barcode luma margin, worst | 95 | 95 |
| Colour bar distance, worst | 1.4 | 1.4 |
| Page frame time p95, camera on and off | 16.7 to 16.8 ms both | 16.7 to 16.8 ms both |

Timestamp error is a frame’s capture time less the page’s draw time for the frame it
shows. A hitch’s blocked frame is left out: it is drawn at its rAF time but reaches the
compositor only when the block ends.
Every frame read, with the barcode’s halves at least 95 levels of luma past their
thresholds and the colour bar within 1.4 of its colour, so the decoder’s thresholds have
wide margins at this scale.
The camera cost the page nothing measurable: its frame times were the same with the
camera on and off, interleaved run by run.

The transitions’ first change and settle were within 0.1 ms of the page’s first and last
frame that moved a pixel, in every run.

### Positive Controls

| Control | Profile A | Profile B |
| --- | --- | --- |
| Hitch of 1 frame | found 3/3; analysers 2, 2, 1 frames | found 3/3; analysers 2, 1, 2 |
| Hitch of 2 frames | found 3/3; analysers 3, 3, 2 | found 3/3; analysers 3, 2, 2 |
| Hitch of 4 frames | found 2/3; analysers 5, missed, 4 | found 3/3; analysers 4, 4, 5 |
| Layout shift of 48 px | found 3/3, 48 px | found 3/3, 48 px |
| One-frame flash | found 3/3 | found 3/3 |

The display gap gives every hitch’s size exactly, in all six runs: the time from the
last frame before the blocked one to the first after it, in frame intervals, less two.
Two findings concern the Phase A frame analysers (`src/measure/analyse.ts`), not the
camera:

- **The pacing analyser over-counts a hitch by one frame in about half the runs.** The
  screencast presents the blocked frame late, bunched with the next one, so nearly all
  of the display gap, about N + 2 intervals, falls before the blocked frame, and the gap
  after it is near zero.
  Counting missed frames gap by gap rounds that first gap to N + 1 missed frames
  whenever it is longer than N + 1.5 intervals.
  The whole gap, from the frame before the blocked one to the frame after it, less two
  intervals, gives N in every run.
- **A 4-frame hitch can end the analysers’ run of motion.** Through the screencast, the
  display did not change for 98.8 to 100.3 ms around profile A’s 4-frame hitches, and
  `STILL_WINDOW_MS` is 100 ms, so in profile A’s second run the analysers saw the motion
  stop and start again rather than a stall, and found no hitch.
  A stall longer than the still window is not reported as a stall at all.
  The verdict failed that run, which is what it should do: the camera and the analysers
  together could not resolve that hitch.

Neither was changed here.
Raising the still window changes when a step reads as settled, and judging a stall over
the bunched pair changes pacing’s definition; both belong to a Phase A change with its
own fixtures.

### Bracketing

`bracket` in `src/measure/calibration.ts` marks profile A against profile B unstable:
delivery during holds moved from 97.3% to 99.5% against a noise floor of 1.8 points,
delivered frames a second from 58.3 to 59.7 against 1.0, and hitch time from 27.4 to 4.8
ms a second against 17.9. The load averages were alike (9.9 to 15.7), so the load
average alone does not describe what changed; within one profile’s three runs, the
spread was smaller than the change between profiles filmed 25 minutes apart.
A measurement run should be bracketed by profiles taken right before and after it.

## Terminal Cast

The terminal has no camera.
`stage/calibrate-terminal.mjs` writes a counter of 120 lines at 60 Hz and five bursts of
40 lines, each line stamped with the time the script wrote it, and the profile holds the
cast’s time for each counter line against that stamp, once the constant offset between
the two clocks is taken out.

| Measure | Runs 1, 2, 3 |
| --- | --- |
| Lines in the cast | 320 of 320, every run |
| Timestamp error, median | 0.3 ms each |
| Timestamp error, p95 | 0.6, 1.2, 0.4 ms |
| Timestamp error, max | 1.6, 5.9, 4.0 ms |
| A burst’s spread | 0 ms: each burst arrived in one event |
| The script’s own lateness, p95 | 0.8, 3.3, 2.4 ms |

The cast times output to within about a millisecond, well under one frame of the render
(`TERMINAL_ERROR_FLOOR_MS`, one frame at the default `video.fps`). The render was not
filmed: it draws each event in the first frame at or after its time, so it adds at most
one frame, and `vidtk verify` checks a master against its cast frame by frame.

## macOS Window Camera

The host built and filmed one probe run (`--repeats 1 --no-overhead`). The backend’s
privacy audit (`src/backends/macos/tcc.ts`) then failed the take: tccd logged a request
for `kTCCServiceSystemPolicyAllFiles` without a preflight, made by `sandboxd` for
`vidtk-macos-host`, with the agent’s process responsible, during the take.
Such a request can show a prompt.
The macOS backend was stopped there, by the rule that no calibration may risk a privacy
prompt, and no profile is recorded for it.
What caused the request is not known; it needs its own investigation before the window
camera is calibrated.

The probe’s numbers are not a profile, but two of them bear on that investigation: the
page drew at 30.3 Hz in the host, half the display’s rate, and the hitch controls were
never filmed cleanly, while the shift and flash were found.

## Floors and Defaults

Each value is in code beside the measurement that set it:

- `DELIVERED_FLOOR_PCT` (`src/measure/calibration.ts`) is below every Chrome run here
  (96.8% at worst) and the page author’s earlier runs on the same Mac (92 to 98%), and
  above the 76% one run delivered at load average 19.
- `READABLE_FLOOR_PCT` allows a frame in a hundred to tear or blend; every frame here
  read.
- `CALIBRATION_REPEATS` (`src/calibrate/scenario.ts`) is the fewest runs with a spread;
  three Chrome runs took 3 min 31 s, and three terminal runs 24 s.
- `TERMINAL_ERROR_FLOOR_MS` (`src/calibrate/terminal.ts`) is one render frame, more than
  ten times the cast’s worst p95 here.
- `SAME_FRAME_MS` and `CONTROL_CELLS` (`src/measure/calibration.ts`) are the tolerances
  that name a control’s frame and size.

## Not Measured Yet

- **A Linux CI profile.** The nightly tier the plan describes needs one: CI’s Chrome,
  display, and load are not this Mac’s.
- **An idle Mac.** Every run here was at a load average of about 10 or more.
- **The macOS window camera**, until the privacy request above is understood.
- **SSIM of a still frame** and the machine’s **thermal state**, which the plan’s table
  lists; neither is computed or recorded yet.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
