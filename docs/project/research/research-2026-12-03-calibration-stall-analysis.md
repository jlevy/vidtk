# Calibration and Stall Analysis Design Notes

Superseded design · 2026-12-03

The [GUI guide](../../guide/gui.md#check-ui-smoothness) documents the shipped workflow:
a motion and blank control, a matching configuration check, and an advisory app audit.
The richer timing and stall analysis below records proposals from the earlier reviews.
Further research is tracked under `vt-wquq` and `vt-hkcx`.

## Overview

Ship an experimental `vidtk calibrate` that records how a capture backend handles a
known workload. Its report should let someone inspect the retained frames, see which
controls were recovered, and replay the analysis offline.
Independently, improve how `vidtk audit` groups captured updates when Chrome delivers
frames in bursts. Keep overall quality grades, calibrated audit thresholds, and CI
performance budgets out of this release.
[UX continuity plan](../specs/active/plan-2026-12-02-ux-smoothness-measurement.md)

## What the Reviews Established

- A live Chrome run recovered several controls but missed the injected four-frame hitch
  while advertising support from three frames.
  Two live native calibration runs hit the frame writer limit.
  Each reported zero camera frames and a failed capture in its receipt, yet the CLI
  exited successfully and advertised support for one-frame stalls.
  [Calibration review](https://github.com/jlevy/vidtk/pull/19#pullrequestreview-6175189318)
- Adding 100 ms to every capture timestamp shifted the measured delay by 100 ms.
  The score-only comparison still reported steady and the advertised uncertainty stayed
  at ±4.3 ms. A Chrome profile captured at 1200×820 also qualified a 1000×620 recording
  with the same camera name.
  [Calibration review](https://github.com/jlevy/vidtk/pull/19#pullrequestreview-6175189318)
- On the same 261-frame Metabrowser take, main kept three settles unconfirmed.
  The proposed stall analyzer confirmed all three, including one with a 211.6 ms gap and
  zero reported misses.
  Its live Chrome report advertised stalls of 232 frames or more even though its
  classifier stops at 150 ms.
  [Stall analysis review](https://github.com/jlevy/vidtk/pull/23#pullrequestreview-6175239436)

## Design

### Calibration Records a Known Workload

Keep the existing calibration page, its frame markers, timed controls, and retained
takes. A run records the capture receipt, track and frames, page markers, and a report
that identifies the scenario and analysis version.
Report per-run status and failure reasons, decoded versus recorded frame counts,
observed page cadence, timestamp differences, and recovery of each known control.
Include the frame references and sample counts that support a result.
Identify results such as layout-shift recovery as measurements of the known fixture.

The clocks have distinct endpoints.
Keep driver dispatch, page event or animation callback, capture timestamp, and receiver
arrival separate. Compare clocks only when the mapping and its uncertainty are recorded.
Retain median offset and variation separately.
A timing offset can include rendering and capture delay, so subtracting it would change
what the result measures.
Chrome’s screencast metadata can report frame-swap time.
The HTML rendering model runs animation callbacks before layout and allows the browser
to vary cadence.
[Chrome DevTools Protocol](https://raw.githubusercontent.com/ChromeDevTools/devtools-protocol/master/pdl/domains/Page.pdl)
·
[HTML rendering model](https://html.spec.whatwg.org/multipage/webappapis.html#update-the-rendering)

Use three run outcomes in the report.
A **valid** run has a compatible receipt and usable observations.
An **incomplete** run retains partial evidence with reasons.
A **failed** run produced no usable result.
A failed capture receipt or zero readable frames excludes the run from capability
summaries. A requested run that is incomplete or failed yields a report and exit 1. A
missed control in a valid capture remains a measured outcome.
Carry backend, camera mode and format, engine and OS versions, viewport, scale, and time
source per run. Reject aggregation of mixed capture identities and keep individual
reports available.

### Output and Replay

Use a fresh output directory per calibration invocation.
A new run refuses a nonempty destination.
Keep partial artifacts and failure reports from that run for inspection.
Write the report atomically.
`calibrate --from <directory>` reads retained runs and prints the report, with
structured output via `--json`. Input takes stay read-only during replay.
Keep the capture and offline paths on the same reader so a replay of retained evidence
reproduces the measurements.

Reuse main’s frame file validation for RGB decoding.
Enforce the same regular-file, image-signature, local-protocol, dimension, and
decoded-size bounds on every decoding route.
Reject malformed receipts per run and continue reading the rest.
Check both calibration and fixture generation against preexisting files.

### Stall Analysis Preserves Observations

The independent stall change groups bunched presentation events before estimating a
short hitch. Keep the elapsed time of every relevant gap.
A scripted hold or extra input can explain a pause.
An expected-motion interval and a matching observed cadence can support an estimate.
Where the evidence is ambiguous, record the unexplained gap, leave settle unconfirmed,
and withhold an incomplete pacing result.
This applies across the classifier’s bounds and whether or not the page later reports
that it is still. Keep main’s `unexplained_gaps_ms` and nullable pacing in the output.

When cadence is known, derive the estimate from the expected updates across the group
and the updates actually observed.
Exercise the same ordinary audit path on both synthetic fixtures and real takes.
A calibration control recovered on a known fixture establishes coverage for that
control, workload, and capture setup.

## Implementation Plan

| Mergeable change | Work | Acceptance |
| --- | --- | --- |
| Experimental calibration | Reconcile the stage and reader from #19 onto main. Keep the recorder and `--from` replay. Fix destination ownership, the RGB decoder, isolated run failures, and report validity. Replace quality grades and thresholds with raw observations and control results. | Clean, degraded, failed, and mixed inputs produce truthful records. Existing files survive. A fresh installed package records and replays the supported GUI workload. |
| Presentation-event accounting | Extract the short-hitch calculation from #23 into a separate PR against main. Keep main’s long-gap and settling behavior. | Bunched updates no longer inflate a hitch count. Pauses and deliberate slow motion remain distinct from missing observations. The preserved Metabrowser recording keeps its unresolved gaps. |

Treat native calibration as a separate backend acceptance check.
Reproduce the 1200×820, scale-2 run and record frame size, encoder and write times,
queue depth, and terminal failure.
Vary capture scale and output storage independently to find the bottleneck.
Use a supported capture configuration or improve throughput while preserving bounded
queues. Require successful live native captures and a test that forces backpressure and
retains an honest failed report before advertising that backend for calibration.

## Validation

| Check | Required evidence |
| --- | --- |
| File and run lifecycle | A nonempty destination survives unchanged. A malformed or failed first run preserves a valid second run without lending its identity to that run. An interrupted run leaves diagnosable artifacts. Invalid frames fail within bounded work. |
| Synthetic timing | A 100 ms timestamp shift changes the measured offset by 100 ms. A clean transition, bunched update, intentional pause, deliberate slow cadence, and long unresolved gap have distinct results. Cover both sides of the existing 100 and 150 ms boundaries and gaps out to one second. |
| Live capture | Run real Chrome on Linux and macOS. Assert a readable take and internally consistent data. Use the page’s retained timestamps for cadence checks instead of a fixed 60 Hz runner assumption. Check known control recovery separately on fixtures. Preserve diagnostics when live capture fails. Validate native capture separately. |
| Clean package install | Extend the existing zero-install path to use the exact candidate `vidtk-cli` tarball, with an empty home and cache, lifecycle scripts disabled, and the installed package read-only. Run the installed `vidtk` binary for a live calibration and an offline replay. Check bundled stages, report output, exit status, and clean resource shutdown. [Publishing](../../publishing.md) |
| Downstream regression | Replay the preserved Metabrowser native take through ordinary audit. Keep Metabrowser’s readiness checks and FDU’s benchmark checks as their performance gates. FDU’s terminal result measures cast output events. |

## Before Applying Calibration to Audit

Collect comparable runs on idle and loaded macOS and Linux systems.
Counterbalance camera-on and camera-off order if reporting overhead.
Establish validity and error ranges per metric on ordinary audit, including held-out
captures, known intentional pauses, and deliberate cadence differences.
Report observed cadence separately from the application’s expected update rate.

Only apply calibration to a take when the recorded capture conditions and analyzer
version match. Keep the raw app observation and attach the applicable uncertainty and
profile identity. A mismatched or inconclusive profile stays diagnostic.
Use these results to decide separately whether per-metric budgets can gate CI. Start
with one Metabrowser scenario whose existing telemetry can cross-check the visual
evidence.

## Tracking

- `vt-0lxr` tracks the experimental calibration PR and its installed-package gate.
- `vt-wquq` tracks the independent presentation-event change.
- `vt-49po` covers ownership and decoder safety.
- `vt-ru00` covers run validity, failure reporting, and mixed identities.
- `vt-2fdi` covers portable live validation.
- `vt-hkcx` and `vt-mdi6` cover later confidence and cross-platform evidence.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
