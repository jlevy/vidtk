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
A capture always differs from the page a little, so a profile passes or fails nothing:
it scores how similar the capture was to what the page drew (`src/measure/quality.ts`).
This note records the profiles measured on 2026-12-02, how they score, and what each
could resolve. The profiles themselves are in `evidence/`:

- [Chrome, profile A](evidence/capture-calibration-chrome-a-2026-12-02.json): 3 runs,
  the first set filmed;
- [Chrome, profile B](evidence/capture-calibration-chrome-b-2026-12-02.json): 3 runs,
  filmed 27 minutes later;
- [Chrome, profile C](evidence/capture-calibration-chrome-c-2026-12-02.json): 2 runs,
  filmed 72 minutes after B with `vidtk calibrate --repeats 2`, the page’s record inside
  each take;
- [terminal](evidence/capture-calibration-terminal-2026-12-02.json): 3 runs, with
  `vidtk calibrate --backend terminal --repeats 3`.

Profiles A and B were filmed through the same code (`filmCalibration` in
`src/calibrate/film.ts`) when the page’s record was a file beside each take; it now sits
in the take as `page-record.json`, and both were measured again from their takes with
`vidtk calibrate --from` under the scoring described here.

## The Machine

An Apple Silicon Mac (`darwin arm64`, 10 cores), with headless Chrome
`Chrome/152.0.7977.83`, asciinema 3.2.1, ffmpeg 7.1.1, and Node v24.19.0. Other agents
were working on the machine throughout: the load average at each take was 9.9 to 16.8,
as each run’s `load` field records.
No measurement here describes an idle machine.

## How a Profile Is Scored

Each run scores each dimension from 0 to 1 against what the page drew (`guiRunScores` in
`src/measure/quality.ts`):

| Dimension | A run’s score |
| --- | --- |
| delivery | page frames captured ÷ page frames drawn, over the whole take |
| timing | frames captured within half a refresh of the page’s draw time, once the run’s median delay is taken out |
| pacing | intervals between captured frames that match the page’s to the frame |
| controls | each injected defect’s measured size against the size the page drew by its own record, averaged; a defect not measured scores 0 |
| fidelity | captured frames whose barcode, bar, and marker all read |
| overhead | the page’s on-time frames with the camera on, against with it off |
| stability | runs measured ÷ runs attempted, times 100 less the spread of the runs’ overall scores |

A control scores by ratio: a hitch of N frames measured as M scores min(N + 1, M + 1) ÷
max(N + 1, M + 1), so one frame long costs a 1-frame hitch a third and a 4-frame hitch a
sixth; a shift scores its measured pixels against 48, and a flash its frames against 1
times the overlap of its box with the page’s. The profile’s score for a dimension is the
median of its runs’ by nearest rank, out of 100, with the runs’ spread beside it as its
noise floor. The overall score is the weighted mean of the dimensions present, with
`WEIGHTS` in `src/measure/quality.ts` and each weight’s reason beside it: delivery and
controls 25 each, since a missed frame reads as the app’s and the controls are the
direct test; timing and pacing 15; fidelity 10; overhead and stability 5.

Grade words come from the score, with the bands in `GRADE_MIN`. A score is a share of
frames, intervals, or sizes got right, so each band is a rate of frames wrong, read
against a step of about a second, 60 frames at 60 Hz:

- **excellent**, 99 and up: under one frame in 100 wrong, so most steps have none;
- **good**, 95: under one in 20, so a step’s metrics are right to a frame or so;
- **fair**, 85: under one in 7, so only effects of several frames read;
- **poor**: more than that.

A first draft set the bands at 95, 85, and 70. Under it profile B graded excellent while
its own resolution said not to trust stalls under 6 frames, so the bands were raised to
the frame rates above.

Beside the scores, a profile says what it can resolve (`Resolution` in
`src/measure/quality.ts`): latency to the worst run’s capture-time deviation at p95 plus
the runs’ spread of the median delay; stalls longer than the longest the camera made on
its own while the page drew every frame; drop rates above the camera’s own worst
`DROP_WINDOW_MS` window; and whether the flash and the shift were measured at their size
in every run. `vidtk audit --calibration` prints a step metric no larger than these as
below resolution.

## Chrome Screencast

The calibration window is 1200 by 820 CSS pixels at scale 2, filmed as JPEG at quality
90, and read at a quarter of a CSS pixel (`ANALYSIS_SCALE`). Each run is one take of the
calibration scenario (13 steps, about 22 s) and one camera-off take of the page in
constant motion.

| Score | Profile A | Profile B | Profile C |
| --- | --- | --- | --- |
| Overall | **93, fair** (runs 93, 91, 97) | **97, good** (97, 98, 97) | **89, fair** (89, 97) |
| Delivery | 97.3 good | 99.4 excellent | 97.1 good |
| Timing | 86.8 fair | 99.7 excellent | 87.1 fair |
| Pacing | 99.1 excellent | 99.5 excellent | 99.5 excellent |
| Controls | 85.0 fair | 90.0 fair | 68.3 poor |
| Fidelity | 100 excellent | 100 excellent | 100 excellent |
| Overhead | 100 excellent | 100 excellent | 100 excellent |
| Stability | 94.2 fair | 98.9 good | 92.1 fair |
| Load average, each run | 12.3, 10.6, 11.9 | 12.1, 9.9, 15.7 | 12.4, 16.8 |

What each could resolve:

| Resolution | Profile A | Profile B | Profile C |
| --- | --- | --- | --- |
| Latency | ±21 ms | ±19 ms | ±22 ms |
| Stalls | 17+ frames | 6+ frames | 9+ frames |
| Longest camera stall, worst and median run | 16, 6 frames | 5, 3 | 8, 6 |
| Dropped, in a 1 s window | above 30% | above 10% | above 20% |
| Hitch time | above 29.2 ms/s | above 11.3 ms/s | above 30 ms/s |
| One-frame flash | 3 of 3 runs | 3 of 3 | 2 of 2 |
| Layout shift of 48 px | 3 of 3 runs | 3 of 3 | 2 of 2 |
| Transitions’ first change and settle | within 0.1 ms | within 0.1 ms | within 0.1 ms |

Profile B’s report opens:

```text
Good (97): trust stalls of 6+ frames, 1-frame flashes and layout shifts; latency to ±19 ms; not stalls under 6 frames.
```

Profile A’s:

```text
Fair (93): trust stalls of 17+ frames, 1-frame flashes and layout shifts; latency to ±21 ms; not stalls under 17 frames.
```

Every frame read in every run, and no frame was repeated, caught half-drawn, or torn.
The camera cost the page nothing measurable: its frame times were the same with the
camera on and off, interleaved run by run (p95 16.7 to 16.8 ms both).
The barcode showed a 16.7 ms refresh (59.9 Hz) in every run.

Two findings come from the scores rather than the old pass or fail:

- **Timing is two-valued.** In five of the eight runs about 13% of frames were about a
  refresh off the run’s usual delay (timing scores 86.6 to 87.3, p95 deviation 15.3 to
  16.5 ms); in the other three nearly every frame kept it (99.7 to 99.8, p95 3.9 to 5.4
  ms). The usual delay itself was 23.4 to 29.1 ms.
  A latency read from a single frame is therefore good to about a refresh, which the ±19
  to ±22 ms resolution says.
- **A stall the camera makes on its own is the binding limit, and it moves with the
  machine.** The longest run of page frames the camera missed while the page drew every
  one was 3 to 16 frames, and it set each profile’s stall resolution.
  It did not follow the load average: profile B’s run at 15.7 missed at most 3 frames in
  a row, and profile A’s at 12.3 missed 16.

### Positive Controls

| Control | Profile A, measured | Profile B | Profile C |
| --- | --- | --- | --- |
| Hitch of 1 frame | 2, 2, 1 | 2, 1, 2 | 2, 1 |
| Hitch of 2 frames | 3, 3, 2 | 3, 2, 2 | 3, 2 |
| Hitch of 4 frames | 5, none, 4 | 4, 4, 5 | none, 4 |
| Layout shift of 48 px | 48, 48, 48 | 48, 48, 48 | 48, 48 |
| One-frame flash | 1, 1, 1 | 1, 1, 1 | 1, 1 |

A hitch is scored against the frames the page’s own clock missed across its block
(`pageHitchFrames` in `src/measure/calibration.ts`), not the size injected, since a busy
machine can run the block long; in all eight runs here the page’s gaps matched the
injected sizes (33.3 to 33.4, 49.9 to 50.0, and 83.2 to 83.4 ms), so no score changed
when that rule came in.
The display gap gives every hitch’s size exactly, in all eight runs: the time from the
last frame before the blocked one to the first after it, in frame intervals, less two.
Every shortfall in the table is one of two known limits of the Phase A frame analysers
(`src/measure/analyse.ts`), not the camera, and the report names each by its bead:

- **vt-hhor: the pacing analyser over-counts a hitch by one frame in about half the
  runs.** The screencast presents the blocked frame late, bunched with the next one, so
  nearly all of the display gap falls before the blocked frame.
  Counting missed frames gap by gap rounds that first gap to N + 1 whenever it is longer
  than N + 1.5 intervals.
  One frame long costs a 1-frame hitch a third of its score, a 2-frame hitch a quarter,
  and a 4-frame hitch a sixth.
- **vt-i5hr: a 4-frame hitch can end the analysers’ run of motion.** Through the
  screencast the display did not change for 98.8 to 100.3 ms around profile A’s 4-frame
  hitches, and `STILL_WINDOW_MS` is 100 ms, so in profile A’s second run and profile C’s
  first the analysers saw the motion stop and start again rather than a stall, and
  measured none. The control scores 0 there, and that run’s controls score falls to 68.

Neither was changed here.
Raising the still window changes when a step reads as settled, and judging a stall over
the bunched pair changes pacing’s definition; both belong to a Phase A change with its
own fixtures.

`HITCH_MARGIN_FRAMES` in `src/measure/calibration.ts`, the window around a hitch the
analysers judge, was tried at 1.5, 2.5, and 3.5 frames on profiles A and B: all 18
hitches measured the same size at each.

### Bracketing

`vidtk calibrate --compare before.json after.json` grades each score’s change against
the larger of the two profiles’ spreads: steady within it, drifted within twice it,
changed past that. Profile A against B drifted: delivery moved from 97.3 to 99.4 against
a noise floor of 1.9, while every other score held within its noise.
B against C drifted too, on delivery (99.4 to 97.1) and overall (97.2 to 88.9 against
7.9). A against C was steady.
The load averages were alike throughout, so the load average alone does not describe
what changed; profiles filmed 27 to 99 minutes apart differed by more than one profile’s
runs did. A measurement run should be bracketed by profiles taken right before and after
it.

Stability is left out of the comparison, since it is itself the spread that sets each
score’s noise floor.

## Terminal Cast

The terminal has no camera.
`stage/calibrate-terminal.mjs` writes a counter of 120 lines at 60 Hz and five bursts of
40 lines, each line stamped with the time the script wrote it, and the profile holds the
cast’s time for each counter line against that stamp, once the constant offset between
the two clocks is taken out.

| Score | Runs 1, 2, 3 | Profile |
| --- | --- | --- |
| Delivery: lines in the cast | 320 of 320 each | 100, excellent |
| Timing: lines within half a frame | 120 of 120 each | 100, excellent |
| Pacing: intervals matched to the frame | 119, 117, 119 of 119 | 100, excellent |
| Stability | overall 100, 100, 100 | 99.5, excellent |
| Overall |  | **100, excellent** |

The report opens:

```text
Excellent (100): trust output timing to ±1.2 ms, inside a frame (16.7 ms at 60 fps).
```

The cast’s time was off by a median 0.3 ms, at p95 0.6, 1.2, and 0.4 ms, and at most 5.9
ms; each burst arrived in one event; the script itself was late by 0.8 to 3.3 ms at p95
against its own schedule, which the cast is not blamed for.
Intervals were off by 0.03 frames on average.
The render was not filmed: it draws each event in the first frame at or after its time,
so it adds at most one frame, and `vidtk verify` checks a master against its cast frame
by frame.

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

## Values Set Here

Each value is in code beside the measurement that set it:

- `GRADE_MIN` and `WEIGHTS` (`src/measure/quality.ts`), as above.
- `BUSY_LOAD_PER_CORE` (`src/measure/quality.ts`), the load past which a report blames a
  busy machine, is not set from a contrast: every run here was above it.
- `MIN_NOISE_POINTS`, the least noise floor `--compare` uses, for a profile of one run.
- `CALIBRATION_REPEATS` (`src/calibrate/scenario.ts`) is the fewest runs with a spread;
  three Chrome runs took 3 min 31 s, two took 2 min 27 s, and three terminal runs 24 s.
- `HITCH_MARGIN_FRAMES`, as above; `SAME_FRAME_MS` and `CONTROL_CELLS`
  (`src/measure/calibration.ts`) are the tolerances that name a control’s frame and box.
- `BAR_PATCHES`, `BAR_PATCH_CSS_PX`, and `MARKER_INSET_CSS_PX`
  (`src/measure/barcode.ts`): patches 4 to 16 CSS px tall and insets 0 to 12 all read
  within 1.4 of their colour over the 2,613 frames of profiles A and B’s first runs.
- `SNAPSHOT_BOUND_MS` (`src/calibrate/film.ts`): the page’s record read in 6 to 11 ms.
- `DECODE_STDERR_BYTES` (`src/measure/decode.ts`). Decoding a take of PNG frames failed
  with ENOBUFS: Node’s `spawnSync` counts stdout and stderr against one `maxBuffer`, the
  bound was exactly the decoded bytes, and ffmpeg’s concat demuxer warned about every
  PNG’s missing duration on stderr.
  Each listed file now has a duration, which silences the warnings, and stderr has 64
  KiB of its own.

## Not Measured Yet

- **A Linux CI profile.** The nightly tier the plan describes needs one: CI’s Chrome,
  display, and load are not this Mac’s.
- **An idle Mac.** Every run here was at a load average of about 10 or more, so
  `BUSY_LOAD_PER_CORE` has no contrast behind it.
- **The macOS window camera**, until the privacy request above is understood.
- **Motion and transition curves.** A score for how closely each frame’s moving content
  matches the page’s position for it, and for a transition’s curve rather than its first
  change and settle, is deferred: the page’s record holds each frame’s draw time but not
  the positions of what moved, so it needs the page to log them and a reader for them.
  The first change and settle already agree with the page to 0.1 ms in every run.
- **SSIM of a still frame** and the machine’s **thermal state**, which the plan’s table
  lists; neither is computed or recorded yet.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
