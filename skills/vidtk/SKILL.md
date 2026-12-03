---
name: vidtk
description: >-
  Make verified demo videos of command-line programs: terminal recordings, README
  GIFs, screencasts, and MP4s of a CLI or TUI really running, with a frame-exact
  timing check, and prepare them for a README on any host. Use when asked for a
  demo video, README GIF, screencast, terminal recording, a video that shows how fast a
  command really runs, or to put a demo in a README.
---
# vidtk

vidtk runs a scripted terminal session for real: each command executes in a PTY under
asciinema, and only the typing is simulated, by a seeded fast-typist model.
It keeps the session as an asciicast, renders it frame by frame in headless Chrome into
a lossless master, checks the master against the recording, and only then derives a
web MP4 and a GIF.

## Run It

Use an installed `vidtk` when there is one; otherwise use the pinned package:

```sh
if command -v vidtk >/dev/null 2>&1; then vidtk doctor
else npx --yes vidtk@0.1.0 doctor; fi
```

`doctor` must report Node 22.12+, asciinema 3.x, ffmpeg with libx264, and a Chrome
(`CHROME_PATH` names one anywhere else). Fonts are fetched into the user cache on the
first render. vidtk writes only the outputs you name and its cache.

## Write a Scenario

A scenario is YAML. Every `run` really executes, in `cwd`, with your permissions, so
read each command before recording. Unknown keys are errors that name the field.

```yaml
title: "mytool: a first look"
terminal: { cols: 100, rows: 30, font_size: 22 }  # make cols fit the widest line
typing: { seed: 1, wpm: 220 }      # a different seed is a different, reproducible take
cwd: .                             # relative to this file; $VAR expands
path: [./bin]                      # prepended to PATH, relative to this file
env: { MODE: demo }                # set for every command; PATH comes from `path`
pass_env: [MYTOOL_CONFIG]          # passed through; others are not (see below)
setup: [make build]                # hidden, before recording starts
steps:
  - comment: "# Narration, typed in italic magenta."
  - run: mytool --help             # typed in bold, then run for real
    label: help                    # names the step in markers and receipts
    hold: 1.5                      # seconds to wait after the next prompt
  - run: mytool watch .
    stop_after: 3                  # SIGINT after 3 s, for long-running commands
    before: [touch seed.txt]       # hidden, just before this step
    during: [{ at: 1, run: touch new.txt }]  # in the background while it runs
    clear: true                    # clear the screen first
```

Commands see only HOME, USER, LOGNAME, SHELL, PATH, the locale (LANG, LANGUAGE,
LC_*), TZ, TMPDIR, TERM, COLORTERM, the terminal size, `env`, and the names in
`pass_env`: never a token or credential exported where vidtk runs.

## Make the Video

```sh
vidtk make demo.yaml --out out/ --gif   # take, capture, verify, deliver
vidtk serve out/demo.cast               # watch the replay in a browser
```

Step by step: `take` → `render --master out/demo.master.mp4` → `verify <cast> <master>`
→ `deliver <master> --profile gif -o out/demo.gif`. Add `--json` to any command for
machine-readable results; exit 1 means a check failed, 2 a usage or environment error.

## Tune the Output

Every capture and encoding value is a setting: put it in the scenario (`video: { gif:
{ fps: 50 } }`) or pass `--set video.gif.fps=50`; a flag beats the file, which beats the
default. `vidtk settings demo.yaml` and `vidtk make demo.yaml --dry-run` print each
value and where it came from, without running anything.

- For a README, add `--gif --webp --still`: WebP as the image, the GIF as the fallback
  that npm and PyPI show, and the still for reduced motion.
  A GIF rate must be 100/n (50, 33.333, 25, 20).
- `--max-bytes 5MB` warns when a delivery is larger and names the knob to turn first:
  frame rate, then width, then quality.
- `vidtk guide encoding` gives each setting’s default, range, and measured cost.

Add `--json` to any command for machine-readable results; exit 1 means a check failed,
2 a usage or environment error. `vidtk --help` lists every command.

## Publish to a README

Never commit demo media. The loop: `prepare` → upload the set to a host →
`check <base-url> --manifest <m> && embed <base-url> --manifest <m> --write`, each with
`--settings demo.yaml` → commit; later, `referenced --unreferenced`, naming every README
that keeps a set in one call, lists old sets to prune. Run the commands `prepare` prints,
which carry these flags. A host that gives each upload its own
URL (GitHub attachments) takes `--url <member>=<url>` per file instead of the base URL.
vidtk prints each step as a command and runs none of them; uploading and deleting change a
host people can see, so get the user’s yes first.

- `vidtk guide github`: what to make, where to host it, the embed, and the `gh` commands.
- `vidtk doctor`: whether `gh` is installed and signed in.

## Done When

- `make` exits 0: every picture change in the master lands on its event’s frame, and
  the MP4 (and GIF) exist with a `.json` receipt beside each.
- The take receipt (`*.receipt.json`) shows each step’s exit code 0, unless the scenario
  meant otherwise, and plausible wall times.
- You have watched the replay or the video before sharing it.

## Boundaries

- Speed is evidence only for the machine and conditions recorded.
  Record on quiet hardware with a warm cache unless the demo is about cold behaviour.
- Programs that query the terminal (cursor position, colour reports) get no answer
  while recording; full-screen TUIs may misbehave.
- The cast keeps every byte of output: never let a recorded command print a secret.
- Web GUIs and macOS app windows are not supported yet.
