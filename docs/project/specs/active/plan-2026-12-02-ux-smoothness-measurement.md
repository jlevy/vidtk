# Plan: Measuring UX Smoothness from Video

**Date:** 2026-12-02

**Author:** Claude (agent), for the vidtk maintainer

**Status:** Phase A is implemented (`src/measure/`, reported by `vidtk audit`); the rest
is a draft, for review

## Overview

vidtk already films scripted runs of web apps, native windows, and terminals, and it
records when each step was sent, when the screen first changed, and when it settled.
This plan turns that into a measurement tool: one that says, from the frames it
captured, whether a transition was prompt and smooth, whether anything jumped, flashed,
or stalled, and whether a new version of an app is as responsive as the old one.

It works in two stages.
First, vidtk measures its own camera against a calibration page whose motion is known
exactly, so every later number comes with the camera’s resolution and noise floor beside
it. Then it measures the app, step by step, against budgets the scenario declares, and
compares two builds with paired statistics.

The same scenario that films a demo measures the app, so a project gets both from one
script.

## Goals

- **Calibrate the camera first.** Report, for each machine and backend, what the capture
  can resolve: the rate it delivers, the frames it drops or repeats, how far its
  timestamps are off, and how much it slows the app.
  A measurement smaller than the camera’s resolution reads “below resolution”, not a
  number.
- **Measure UX per step** from frames: input to first visible change, time to settle,
  frame pacing during a transition, motion consistency against the declared easing,
  layout shifts, flashes, blank or half-painted frames, and visible busy states.
- **Budget it.** A scenario step can declare what it expects (`ready under 200 ms`, `no
  layout shift`, `no hitch over 2 frames`), and `vidtk check` fails a step that misses.
- **Compare two builds.** `vidtk compare` runs a scenario against two versions of an app
  in interleaved order and reports, per step, whether the difference is real and how
  large it is.
- **Layer by surface.** A core that works on any frames (terminal included), a web layer
  that adds what Chrome can report about itself, and a native layer for macOS windows.
- **Prove every analyzer.** Each metric has a fixture with an injected defect it must
  find and a clean fixture it must pass.

## Non-Goals

- **A physical camera rig** (a high-speed camera pointed at a monitor).
  It is the only way to see true glass-to-glass latency, but this plan measures what the
  compositor hands the capture API, and says so.
- **Replacing in-app telemetry.** Metabrowser’s `perf.js` and Chrome’s own traces stay
  the authority for what the app’s main thread did; vidtk cross-checks them against what
  reached the screen.
- **Production field monitoring.** This is a lab tool for scripted runs.
- **Terminal pacing beyond output timing.** A terminal’s smoothness is mostly the timing
  of its output; the core metrics cover it, and nothing terminal-specific is planned
  beyond echo latency and output stalls.

## Background

### What vidtk Records Today

- **Cameras.**
  - Chrome `screencast` uses CDP `Page.startScreencast` with `everyNthFrame: 1`. Frames
    arrive only when the compositor draws, each with Chrome’s own timestamp (`wall_ms`)
    and the time vidtk received it (`received_ms`). The 60 fps setting
    (`video.camera.fps`) is a ceiling, not a rate.
  - Chrome `stepped` drives virtual time and takes screenshots.
    It was meant to be deterministic and in practice is not.
  - macOS `camera-window` uses ScreenCaptureKit through the in-process host.
    It keeps only complete frames and reports delivered, repeated, and idle frames and
    the largest gap. This backend lives on the `phase-2-macos` branch, not yet on main.
  - Terminal takes record bytes, not paint.
- **Per step**, `StepResult` records `first_change_ms`, `ready_ms`, `still_ms`, and the
  frame count. The track (`track.jsonl`) holds every frame, input, wait, and busy record;
  the receipt (`receipt.json`) holds camera statistics and the machine’s load.
- **Settling** (`src/core/helper.ts`) treats a page as still when no DOM mutation,
  resize, or running animation happened over `wait.still_frames` frames.
- **Cadence** (`src/core/cadence.ts`, replaced in Phase A by `src/measure/`) computed,
  for named steps, frames delivered, the largest gap, and missed frames at 60 Hz.
  Nothing called it outside its tests.
- **Checks** (`src/verify/gui.ts`) judge the take as a recording: waits resolved, input
  landed, holds long enough, no loading state on screen, captions placed.
  None judges the app’s speed or smoothness.
  The only budget is file size (`src/verify/budget.ts`). Latencies are reported with no
  verdict.

### What Metabrowser Measures Today

- **`src/metabrowser/static/perf.js`** listens for long tasks, long animation frames,
  layout shifts, LCP, and event timing.
  Under WebKit, which lacks most of those entries, it falls back to gaps between
  animation frames.
- **`performance-budgets.toml`** gates a few routes.
- **`explorations/performance-loop/`** measures transitions in Chrome, with metrics such
  as painted-ready time, blank and placeholder frames, and region movement, and judges
  pairs of runs by ratio.
  It is not in CI, and it is Metabrowser-specific.
- **Its gui-demo run on a loaded Mac** shows why calibration comes first: the screencast
  delivered 37–42 fps with 35–84 ms gaps during a 180 ms slide, and ScreenCaptureKit
  delivered 47 fps. Neither number says whether the app or the camera was slow.

### Prior Art

| Tool | What it does well | What it lacks for this |
| --- | --- | --- |
| WebPageTest, `visualmetrics.py` | Visual progress and Speed Index from video; a coloured frame marks the start | Page loads only; Mozilla found its progress inflated, so validate before reuse |
| sitespeed.io, browsertime | Video metrics plus Mann-Whitney and Wilcoxon comparison of runs | Records at 30 fps, too coarse for pacing; loads, not interactions |
| Chromium dropped-frame metrics | Percent dropped frames over 1 s windows, worst and p95; a taxonomy of partial and stale frames | Chrome’s view of itself, not what a capture saw |
| MotionMark | Detects the display’s refresh rate; separates mutation from animation frames | A benchmark of the engine, not of an app |
| NVIDIA FCAT, PresentMon | A colour bar per frame makes drops and runts visible in capture; display-change intervals as pacing truth | Games on Windows; needs the app to draw the bar |
| TestUFO | Constant-velocity patterns that make judder visible | A visual test for people, with no analysis |
| Apple hitch ratio | Hitch time per second of scrolling, with 5 and 10 ms/s thresholds | Instruments only |
| Android `frameOverrunMs` | Per-frame overrun percentiles | Android only |
| GUIWatcher, MobileGUIPerf | Research that finds lag in Android screencasts | Research code, Android only |
| CLS and INP definitions | Standard scoring for layout shift and input latency | Need in-page observers, which WebKit lacks |

No tool does what this plan proposes: scripted interactions across a Chrome tab, a
native WebKit window, and a terminal; measured from the frames a calibrated camera
captured; budgeted per step; compared between builds; and filmed into a demo by the same
run. vidtk is close already, since it owns the scenario, the cameras, and the track.
The pieces worth borrowing are the FCAT colour bar and TestUFO patterns for calibration,
Chromium’s dropped-frame windows and Apple’s hitch ratio for pacing, the CLS formula for
shifts, INP for input latency, and browsertime’s paired statistics for comparison.

## Design

### Principles

- **A gap is not a drop.** The screencast delivers a frame only when something drew, so
  a 50 ms gap during a still page is correct, and the same gap during an animation may
  be the camera’s fault, not the app’s. Every pacing metric is judged against the
  calibration run on the same machine and backend, and only within windows where
  something was supposed to move.
- **Analyse native frames.** Metrics run on the variable-rate frames as captured, with
  their timestamps, before any resampling to a constant rate for video.
- **Values live in code.** Every threshold and default is a constant beside its
  definition, with the measurement that set it.
  This plan names proposals; the numbers are settled by Phase B’s measurements.
- **Every analyzer has negative probes.** A metric that never fails is not trusted until
  a fixture with the defect makes it fail.
- **Measuring is a mode.** A demo take optimises for a good video; a measurement run
  turns off what perturbs timing (pointer easing, typing jitter, idle compression) and
  repeats.

### Layers

| Layer | Applies to | Adds |
| --- | --- | --- |
| Core | Any frames: Chrome, macOS window, terminal render | Change detection, input-to-change latency, settle time, pacing, stalls, flashes, blank frames, motion and shift analysis by block matching |
| Terminal | Terminal takes | Echo latency (key sent to its byte rendered), output stalls, with idle compression off |
| Web | Chrome takes | CDP tracing of dropped and partial frames; in-page layout-shift, long-animation-frame, and event-timing entries; used to cross-check the core |
| Native | macOS window takes | ScreenCaptureKit frame status and dirty rectangles; display-link timing from the host; rAF gaps where WebKit lacks the entries above |

The core is the contract: a metric belongs there when it can be computed from frames and
timestamps alone. Layers add evidence and explain a core finding; they never replace it,
since the core is what makes builds and engines comparable.

### Stage 1: Calibrate the Camera

**The calibration stage.** A new page, `stage/calibrate.html`, in plain JavaScript with
no dependencies, draws on every animation frame:

- **A frame-ID barcode:** a Gray-coded strip of the frame counter and of
  `performance.now()`, readable from any captured frame, so the analyser knows exactly
  which app frames the camera saw, skipped, or repeated.
- **An FCAT-style colour bar** that cycles through a fixed colour sequence, so a missing
  colour is a dropped frame and a split bar is a torn or partial frame.
- **Constant-velocity motion:** bars sliding at known pixels per frame and lines
  rotating at known degrees per frame, so judder shows as uneven displacement.
- **Full-screen transitions** of known duration and easing: a fade, a slide, and a wipe,
  each started by a scripted step, so latency and settle time have exact answers.
- **Markers:** a key-colour flash on each input, so input-to-change latency has a known
  zero.
- **Positive controls:** on cue, the page injects a hitch of 1, 2, and 4 frames by
  blocking its main thread, a layout shift of known size and distance, and a one-frame
  flash. The analyser must find each one, at the right step, with the right size.

A matching scenario, `examples/calibrate/calibrate.yaml`, runs it through each backend.
A terminal calibration script prints a counter and timed bursts at a known rate.
The terminal has no camera, so its profile times the cast against the script’s own
clock; the render adds at most one frame, and `vidtk verify` already checks a master
against its cast frame by frame.

**The capture profile.** `vidtk calibrate [--backend chrome|macos|terminal]` runs the
calibration scenario and writes `calibration.json`:

| Measure | Meaning |
| --- | --- |
| Refresh rate | Detected from the barcode’s frame intervals |
| Delivered rate | Captured frames per second during constant motion |
| Dropped, repeated, partial | Counted against the barcode and colour bar |
| Timestamp error | Capture timestamp minus the page’s own `performance.now()` |
| Input-to-first-frame | Marker flash to first captured frame showing it |
| Fidelity | Barcode readability and its luma margin; the colour bar’s distance from its colour (SSIM of a still frame is deferred) |
| Overhead | Page frame time with the camera on versus off, interleaved |
| Noise floor | Run-to-run spread of each metric over N repeats |
| Control recovery | Each injected defect’s measured size against the size the page drew, by its own record |
| Load | Load average and CPU count, as in the receipt (thermal state is not recorded yet) |

A capture always differs from the page a little, so a profile passes or fails nothing.
It scores each dimension from 0 to 100 by how near the capture came to what the page
drew (the share of frames delivered, the share timed within half a frame, the share of
intervals that match the page’s, each control’s measured size against the size the page
drew, and so on), grades each from its score, and weighs them into one overall score.
It says first what a profile of this camera can resolve (latency to so many
milliseconds, stalls of so many frames or more, whether one-frame flashes and shifts
show), and names the likely cause of any dimension below good with what to try.
Every later measurement on that machine carries the profile’s score and its weak
dimensions, and reads a metric the camera could make on its own as below resolution.
That is how a loaded machine, a misbehaving Chrome, or a throttled capture gets caught
before it is blamed on the app; a script that must not measure with a poor camera asks
for a minimum score (`--min-quality`).

**Bracketing.** A measurement run calibrates before and after itself (cheaply, a few
seconds of the calibration page).
Phase B provides the comparison (`vidtk calibrate --compare before.json after.json`);
`vidtk measure` in Phase C runs it around a measurement.
Each score’s change is graded against the larger of the two profiles’ spreads: steady
within it, drifted within twice it, changed past that, when the machine changed under
the run.

### Stage 2: Measure the UX

Each metric is computed per step, inside the window from the step’s input to its settle,
plus a margin.

| Metric | Definition | Source |
| --- | --- | --- |
| Input to first change | Input sent to the first captured frame that differs in the step’s region; the INP analogue | Core |
| Settle time | Input to the first frame after which nothing changes for the still window | Core (exists as `ready_ms`, `still_ms`) |
| Pacing | Display-change intervals while the region moves; dropped-frame percentage over the worst 1 s window and p95; longest stall | Core, cross-checked by Web tracing |
| Hitch ratio | Milliseconds of stall per second of motion, Apple’s measure | Core |
| Motion consistency | Displacement per frame by block matching or phase correlation; jerk; fit to the declared easing and duration | Core |
| Visual layout shift | Content that moved without a motion step, scored as impact × distance like CLS, in session windows | Core, cross-checked by in-page layout-shift entries |
| Flash and flicker | A region that changes and changes back within a few frames | Core |
| Blank and partial frames | Frames mostly background, or with a torn colour bar, during a transition | Core |
| Busy states | A spinner or skeleton shown, and for how long, against the app’s declared delay | Core with the existing loading check |
| Visual progress | Speed Index style progress curve, for loads | Core |

Motion and mutation frames are told apart as MotionMark does: a frame where content
translates is motion, a frame where content is replaced is mutation.
Pacing applies to motion; latency and settle apply to both.

### Budgets in the Scenario

A step gains an optional `expect:` block; the scenario schema stays strict, so a
misspelt budget fails validation.

```yaml
steps:
  - click: nav(Notes)
    wait: page(Notes)
    expect:
      first_change: 100ms
      settle: 300ms
      hitch: 2 frames      # no stall longer than two frame intervals
      shift: none          # no unanimated layout shift in this step
      flash: none
```

A `measure:` profile at the top of the scenario sets defaults for every step, so a
project states its standards once.
Defaults live in `src/core/settings.ts` with the measurement that set them.

### Measure Mode

`vidtk measure <scenario>` runs a scenario for numbers rather than a video:

- the real-time camera only, since virtual time does not measure the app;
- pointer and typing jitter and idle compression off, so inputs land on schedule;
- N repeats (the default set from Phase B’s noise floors), cold and warm runs kept
  apart;
- calibration brackets and the receipt’s load stamps;
- output to `measure/` beside the take: `metrics.json` per step and per run, a
  change-energy timeline, a filmstrip per step, and a heatmap of where pixels moved.

`vidtk make` keeps filming demos as it does now, and reports the same metrics as
advisory notes, so a demo take that hitched says so.

### Comparing Two Builds

`vidtk compare --a <url-or-command> --b <url-or-command> <scenario>`:

- interleaves runs ABBA, so drift in the machine falls on both sides equally;
- brackets the whole comparison with calibration runs;
- pairs runs and reports, per step and metric, the median ratio, a Wilcoxon signed-rank
  test, and Cliff’s delta for effect size;
- judges each step against the tolerance the scenario names, with the experiment loop’s
  defaults of 1.3× for a rough cut and 1.1× or 1.05× for careful claims;
- writes side-by-side filmstrips for every step that differs, so a reader can see the
  difference, not only its p-value.

A result smaller than the calibration noise floor reads “no difference this capture can
resolve”.

### Proving the Analysers

Every metric has fixtures under `tests/fixtures/measure/`:

- **Synthetic frames:** generated sequences with exact, known defects (a 2-frame stall,
  a 40 px shift, a one-frame flash, an ease-out replaced by linear).
- **Captured calibration takes:** the calibration page’s positive controls, captured
  through each backend and committed as small fixtures.
- **Clean controls:** the same sequences without the defect, which must pass.

A golden transcript pins `vidtk calibrate`, `vidtk measure`, and `vidtk compare` output
on the synthetic fixtures, so the metrics cannot drift silently.

## Implementation Plan

Each phase is a stacked pull request with its own beads.

### Phase A: The Analyser Core on Existing Takes

- [x] A frame-analysis module over the track’s frames (`src/measure/`): change detection
  per region, input-to-change, settle, stalls, and display-change intervals.
- [x] Replace `stepCadence` with the analyser’s pacing, reported by `vidtk audit` as
  advisory.
- [x] Synthetic-frame fixtures with injected defects and clean controls.
- [x] `metrics.json` written into a take by `vidtk audit`; no new checks yet.

### Phase B: Calibration and Capture Profiles

- [x] `stage/calibrate.html` with the barcode, colour bar, motion, transitions, markers,
  and positive controls.
- [x] `vidtk calibrate` for Chrome screencast and the terminal; macOS once its backend
  lands on main. The command takes `--backend macos`, but its first run was stopped for a
  privacy request the backend’s own audit flagged
  ([the calibration research](../../research/research-2026-12-02-capture-calibration.md)),
  so the window camera has no profile yet.
- [ ] Measure the profiles on an idle and a loaded Mac and on a Linux CI runner; set the
  grade bands and default repeat counts from those measurements, recorded beside the
  constants. Done for a loaded Mac, which graded the profiles and set the repeats; an
  idle Mac and a Linux CI runner are still to be measured.
- [x] Scored profiles: each dimension’s similarity to the page, its grade, what a
  profile can resolve, causes and remedies, and `--min-quality`.
- [x] Bracketing (`--compare`) and “below resolution”, each metric compared like with
  like.

### Phase C: Budgets and Checks

- [ ] `expect:` and `measure:` in the scenario schema, with validation and errors.
- [ ] Checks that fail a step over budget, named in `vidtk check` output.
- [ ] `vidtk measure` with repeats and the measure-mode settings.

### Phase D: Motion, Shift, and the Web and Native Layers

- [ ] Block matching or phase correlation for motion and visual layout shift.
- [ ] Easing fit against a declared duration and curve.
- [ ] Web layer: CDP tracing of dropped frames and in-page observer entries, reported
  beside the core’s numbers.
- [ ] Native layer: ScreenCaptureKit dirty rectangles and frame status, and host
  display-link timing.

### Phase E: Comparison

- [ ] `vidtk compare` with ABBA order, paired statistics, tolerances, and filmstrips.
- [ ] A golden comparison of two synthetic builds, one with a known regression.

### Phase F: Metabrowser Adoption

- [ ] Port Metabrowser’s transitions scenario to `expect:` budgets.
- [ ] A nightly Linux Chrome measurement tier, which calibrates first and compares
  against `main`.
- [ ] Feed `vidtk compare` results into the experiment loop’s records, and retire what
  `explorations/performance-loop/` duplicates.

## Testing Strategy

- Unit tests per metric on synthetic frames, each with a defect fixture that must fail
  and a clean fixture that must pass.
- Golden transcripts for `calibrate`, `measure`, and `compare` output on fixtures.
  The `calibrate` fixtures are real Chrome steps (the two-frame hitch, the layout shift,
  and the flash) with their frames stored as PNG at the analysis size, which vidtk reads
  without ffmpeg, so the golden runs where ffmpeg is not installed.
- A Chrome integration test that captures the calibration page and recovers every
  positive control within tolerance; it runs where Chrome runs in CI. It excepts the
  four-frame hitch, which the frame analysers’ still window misses through the
  screencast in some runs (vt-i5hr;
  [the calibration research](../../research/research-2026-12-02-capture-calibration.md)).
- The macOS integration test runs on a Mac with the in-process host, never with computer
  use, and needs no privacy grant beyond the app’s own window.

## Open Questions

1. **Analysis runtime.** Block matching on every frame of a 60 fps take may be slow in
   Node. Options are downscaled analysis, a WebAssembly kernel, or ffmpeg filters
   (`mpdecimate`, `ssim`, motion vectors).
   Phase A measures before choosing.
2. **CI noise.** Shared runners are noisy.
   Phase B’s profiles say whether CI can resolve a 1.1× difference or only a 1.3× one,
   and the nightly tier’s tolerance follows from that.
3. **High refresh rates.** A ProMotion display runs at up to 120 Hz.
   Detecting the refresh rate handles it, but budgets in frames and in milliseconds then
   differ; budgets should probably be in milliseconds with frames as a reading.
4. **ScreenCaptureKit timing.** Its frame timestamps’ clock and its reported throttling
   to low rates for some windows need measuring before the native layer trusts them.
5. **Convergence with Metabrowser.** Which of `explorations/performance-loop/` moves
   into vidtk and which stays as Metabrowser-specific scenarios.

## References

- [cli-animate plan](plan-2026-10-04-cli-animate.md), the terminal recorder vidtk grew
  from
- `src/measure/`, `src/core/helper.ts`, `src/verify/gui.ts`, `src/core/settings.ts`: the
  code this plan extends
- WebPageTest visual metrics: <https://github.com/WPO-Foundation/visualmetrics>
- browsertime: <https://github.com/sitespeedio/browsertime>
- Chromium dropped-frame metrics:
  <https://chromium.googlesource.com/chromium/src/+/main/docs/speed/graphics_metrics_definitions.md>
- MotionMark: <https://browserbench.org/MotionMark/>
- PresentMon: <https://github.com/GameTechDev/PresentMon>
- TestUFO: <https://www.testufo.com/>
- Cumulative Layout Shift: <https://web.dev/articles/cls>
- Interaction to Next Paint: <https://web.dev/articles/inp>

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
