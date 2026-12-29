---
name: vidtk
description: >-
  Record scripted demos and inspect UI behavior from real captures. Use for terminal,
  web, and native macOS demos, or to check GUI transitions, pacing, blank frames,
  flashes, and loading states.
---
# vidtk

Use `vidtk make` to record, render, and verify a demo in one command.
Use `take`, `audit`, `serve`, and `render` as separate steps when investigating UI
behavior. vidtk records real terminal programs, web GUIs in headless Chrome, and native
macOS WKWebView windows.

## Run It

Use an installed `vidtk` when there is one.
From a vidtk checkout, run `npm ci --ignore-scripts` and `npm run build`, then use
`node dist/src/cli/bin.cjs` in place of `vidtk`. For a submodule checkout, build inside
the submodule and use the path to its entry point from the consuming repository.
If the pinned version is on npm, you can run it without a checkout:

```sh
if command -v vidtk >/dev/null 2>&1; then vidtk doctor
else npx --yes vidtk-cli@0.2.0 doctor; fi
```

`vidtk doctor` names each program the pipeline needs, whether it is there, and how to
install what is missing.

## Check UI Smoothness

Run `vidtk calibrate --help` first.
If your pinned npm release lacks the command, build the checkout or submodule and use
its entry point.
Write a GUI scenario for the actual interaction, including the readiness
condition and enough time to see it settle.
Use the same backend, camera, window size, and scale for the controls and app take.

```sh
vidtk calibrate app.yaml --out out/ui-controls
vidtk take app.yaml -o out/app.take
vidtk audit out/app.take --calibration out/ui-controls/calibration.json --json
```

- Start with a fresh output directory.
  The calibration runs a bundled page and checks that motion and an intentional blank
  reached the frame analyzer.
  It leaves a take and a report.
  `vidtk calibrate --from out/ui-controls` rechecks that capture offline.
- `calibration.matched: true` means the two controls were visible with matching capture
  settings. If it is false, read the reasons and repeat the controls when settings
  differ. A failed or incomplete take can still provide evidence to inspect.
- Read `metrics.steps` for first change, unconfirmed settle, gaps, blanks, and flashes.
  In `vidtk serve out/app.take`, seek to `(anchor_ms + at_ms) / 1000` seconds for a
  reported blank or flash.
  Report the step, time, observation, and whether it was intended.
  Review the surrounding frames for short or localized artifacts, and keep unexplained
  gaps visible in the report.
  Use `video.backend: chrome` for web apps and `video.backend: macos` for a native
  WKWebView window or a compatible custom host.
  See `vidtk guide gui` for scenario syntax and the audit fields.

### Compare UI Changes

Run the same scenario against both builds and keep each take and audit under a different
name. Keep the backend, viewport, camera, test data, and cache state the same.
Compare script readiness separately from what the camera observes.

Inspect the same interaction in both replays.
For a preference review, render the two takes, trim the excerpts around the same input,
and show them side by side in a small HTML page or a single video.
Share the route and timing you compared, any capture limitations, and the clips or take
paths. A UI inspection can end with the audit and replay evidence.

## Find Your Way

| Command | What it tells you |
| --- | --- |
| `vidtk --help` | every command; `vidtk <command> --help` gives its options |
| `vidtk channels` | the channel profiles and what each delivers; `vidtk channels <name>` gives a profile’s values and why |
| `vidtk guide <channel>` | what to make for that channel, how to host and embed it, and its platform limits with their sources |
| `vidtk settings <scenario>` | every setting, its value, and where it came from; `make --dry-run` does the same |
| `vidtk schema` | the scenario JSON Schema: every field a scenario takes, with its type and default (`--targets` for a GUI target map) |
| `vidtk guide encoding` | each setting’s default, range, and measured cost |
| `vidtk guide gui` | how to film a web GUI in headless Chrome or a native macOS window: the scenario, its target map, the checks, and `vidtk audit` |
| `vidtk guide` | every guide, such as `vidtk guide github` for publishing to a README |

## Make a Video

1. Write a scenario (conventionally named `*.vidtk.md` with YAML front matter and
   optional Markdown notes, or `*.vidtk.yaml`, starting with `format: vidtk/v1.0` so
   scripts are self-describing video scripts; plain `.yaml`/`.md` without `format` also
   work, and vidtk strips `.vidtk.*` when naming outputs): a YAML document of steps,
   each a `run` (a command, typed and then run for real) or a `comment` (narration).
   Unknown keys are errors that name the field.
   For a web GUI, `vidtk guide gui` gives the scenario and its target map.

   ```yaml
   format: vidtk/v1.0
   title: "mytool: a first look"
   terminal: { cols: 100, rows: 30 }
   steps:
     - comment: "# What mytool does, in one line."
     - run: mytool --help
       hold: 1.5
   ```

2. For web or native macOS demos (`video.backend: chrome` or `macos`), set
   `stage.style: studio` for neutral monochrome studio framing (bottom-left compact dark
   keycaps, lower-right frosted `glass` callouts, unscaled 1x auto-hiding cursor).
   Add optional brand touches with `stage.accent`, `stage.title_bar_mark`,
   `callout.image`, and `callout.wordmark`. Use per-step `callout:` for drop-in title
   cards or frosted panes, `key: { hold: Shift, seconds: ... }` for held keys,
   `scroll.duration` for smooth scrolls, `warmup:` (or `--no-warmup`) to warm caches in
   the live browser before frame 0, and `ambient:` in `targets.yaml` for live telemetry
   widgets.

3. Pick the channel with `vidtk channels`, then
   `vidtk make demo.vidtk.yaml --channel <name>`. Any value a channel sets can be
   overridden with `--set <path>=<value>` or in the scenario.
   To iterate on stage or encoding settings without filming again, preview with
   `vidtk serve out/demo.take --settings demo.vidtk.md` and re-deliver with
   `vidtk make demo.vidtk.md --from out/demo.take`.

4. Watch it with `vidtk serve out/demo.cast` (`out/demo.take` for a GUI take), or open
   the delivered files.

5. Follow `vidtk guide <name>` to host and embed it.
   vidtk talks to no host: it prints each upload or delete as a command and runs none.
   Those change what people can see, so get the user’s yes first.

Add `--json` to any command for machine-readable results.
Exit 1 means a check failed or something unexpected went wrong (rerun with `--verbose`
for the cause); 2, a usage or environment error.

## Before Sharing a Video

- `make` exits 0: every picture change in the master lands on its event’s frame (for a
  GUI scenario, every GUI check passes), and each delivery exists with a `.json` receipt
  beside it.
- `make` printed no size or limit warning, or the user accepted it.
- Each step in the take receipt (`*.receipt.json`) exited 0, unless the scenario meant
  otherwise.
- You have watched the replay or the video before sharing it.

## Boundaries

- Every `run` executes in the scenario’s `cwd` with your permissions: read each command
  before recording.
- Commands see only a short list of environment variables plus the scenario’s `env` and
  `pass_env`, but the recording keeps every byte of output: never let a recorded command
  print a secret.
- A GUI scenario’s `setup` and `server` run for real, like a `run` step, and the page it
  opens gets real input.
- Speed is evidence only for the machine and conditions recorded.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
