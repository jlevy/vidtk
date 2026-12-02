# vidtk

vidtk (video toolkit) makes demo videos of software from scripts.
A scenario file says what to type, run, or click; vidtk runs it for real, films it, and
renders a lossless master, a web MP4, and the GIF, WebP, or still a channel needs.
`verify` then proves the video changes exactly where the recording does, and `make`
delivers nothing that fails.

This release films terminal programs (command-line tools and TUIs) and web GUIs in
headless Chrome. Native macOS app windows are next; the plan is in Metabrowser’s
[shared demo toolkit plan](https://github.com/jlevy/metabrowser/pull/1014).

## Why It Exists

A demo of a command-line tool has to look clean and tell the truth about what the tool
does and how fast it does it.
Existing tools each do part of that:

- **Recorders capture the truth but not a script.** asciinema records a real session
  exactly, but someone has to type it live, and the recording keeps every hesitation.
- **Scripted recorders distort time.** VHS films a browser terminal on the wall clock
  while the command runs; measured on fdu, it made 25 fps when 60 was asked for, and
  slowed the filmed program from 200 ms to 278 ms.
- **Renderers disagree.** asciinema-player and agg draw block characters as full-cell
  fills, so `█▓░` bar charts merge, and a replay and a GIF of one cast can differ.
- **Encoding defaults are wrong for terminal video.** Plain ffmpeg conversion uses
  BT.601 colour for high-definition video that players read as BT.709.

vidtk composes asciinema, xterm.js, headless Chrome, and ffmpeg into one pipeline:

- **Scripted, but real.** Commands run for real in a recorded PTY; only the typing is
  simulated, by a seeded keystroke model fitted to fast-typist data.
  The next prompt appears the instant a command exits, so its duration is visible.
- **Rendered on the recording’s clock.** Video is made by seeking a page frame by frame
  on the cast’s timeline, never by filming it, so no frame is dropped and the recorded
  program is never slowed.
- **Proved, not assumed.** `verify` checks that every picture change in the lossless
  master lands on the frame of the event that caused it.
- **One look everywhere.** The browser replay and every video come from the same stage
  page in the same pinned font, so what you embed and what you publish are the same
  pixels.
- **Built for agents.** `make` runs the whole pipeline, every command takes `--json`,
  and `vidtk skill install` installs an agent skill.

## Run It

vidtk needs Node 22.12 or newer and these system tools; `vidtk doctor` checks them:

- asciinema 3.x
- ffmpeg built with libx264, and with libwebp for WebP (on macOS, Homebrew’s
  `ffmpeg-full`: its plain `ffmpeg` has no WebP encoder)
- Google Chrome or Chromium (found in the usual places, or named by `CHROME_PATH`)

Run a pinned version with no install:

```sh
npx vidtk@0.1.0 doctor
npx vidtk@0.1.0 make demo.yaml --out out/ --gif --webp
```

Always pin the version: an unpinned `npx vidtk` runs whatever is newest.
A project can instead pin vidtk as a dev dependency and run `npx vidtk`, and
`npm install -g vidtk` installs it globally.

vidtk writes only the outputs you name and its user cache (`$VIDTK_CACHE_DIR`, else
`$XDG_CACHE_HOME/vidtk`, else `~/Library/Caches/vidtk` on macOS and `~/.cache/vidtk`
elsewhere), where it keeps the stage fonts it fetches on first use.
It never writes into its own package, so it runs the same from a read-only `npx` cache.

## Commands

| Command | Does |
| --- | --- |
| `make <scenario> [--out dir] [--gif] [--webp] [--still]` | Take, render a lossless master, verify, and deliver the web MP4 (and GIF, WebP, still PNG) |
| `take <scenario> [-o path]` | Run the scenario for real; write the cast and `*.receipt.json`, or a GUI take’s directory |
| `render <cast or take> [-o video] [--profile web\|gif\|webp\|still\|master] [--master path]` | Capture the cast or GUI take and deliver one profile, with a `<video>.json` receipt |
| `verify <cast or take> <master> [--web video] [--still png]` | Check the lossless master frame by frame against the cast, or run every GUI check |
| `deliver <master> -o video [--profile web\|gif\|webp\|still]` | Derive another delivery from a kept master |
| `serve <cast or take>` | Serve the replay page, or play a GUI take with a scrubber, on localhost |
| `audit <take>` | List what a GUI take waited on, step by step: busy states shown and requests made again |
| `settings [file]` | List every setting with its value and where it came from |
| `doctor` | Report the programs and fonts the pipeline needs |
| `fonts` | Fetch the pinned Planetaire Mono fonts into the cache, verified by SHA-256 |
| `skill` / `skill install [--user] [--dry-run]` | Print the agent skill, or install it |

Every command takes `--json`, `--quiet`, `--verbose`, and `--color <when>`.
The pipeline commands take `--set <path>=<value>` for any setting and `--dry-run` to
print the resolved settings without running anything.
Results go to standard output and progress to standard error.
The exit status is 0 for success, 1 for a failed check, and 2 for a usage or
environment error.

## Scenarios

A scenario is YAML; unknown keys and bad values are errors that name the field.

```yaml
title: "mytool: a first look"
terminal: { cols: 100, rows: 30, font_size: 22 }
typing: { seed: 1 }          # wpm and jitter have defaults too
cwd: .                       # relative to this file; $VAR and ${VAR} expand
path: [./bin]                # prepended to PATH, relative to this file
env: { MODE: demo }
pass_env: [MYTOOL_CONFIG]
setup: [make build]          # hidden, before the recording starts
steps:
  - comment: "# Every command really runs."
  - label: help
    run: mytool --help
    hold: 1.5                # seconds after the next prompt appears
  - run: mytool watch .
    stop_after: 3            # then SIGINT
    before: [touch seed.txt] # hidden, just before this step
    during: [{ at: 1, run: touch new.txt }]
    clear: true
video: { gif: { fps: 50 } }  # any setting; see the encoding guide
```

Commands run with only an allowlist of vidtk’s environment: HOME, USER, LOGNAME,
SHELL, PATH, the locale (LANG, LANGUAGE, LC_*), TZ, TMPDIR, TERM, and COLORTERM, plus
`COLUMNS` and `LINES` from `terminal`, the scenario’s `env`, and the variables named in
`pass_env`. A token exported where vidtk runs never reaches a recorded command.
[`src/core/env.ts`](src/core/env.ts) holds the list.

Typed commands are bold, and `comment` steps are italic magenta, so narration never
reads as output.
Typing comes in bursts, fast within a word with irregular pauses between words; [`src/core/typing.ts`](src/core/typing.ts) documents the model.
`examples/terminal/hello.yaml` is a small complete example.

## GUI Scenarios

A GUI scenario sets `video.backend: chrome` and names a page, a server to start, and steps
that point, type, and press keys. The driver moves a modelled pointer along a bowed path,
types with the same keystroke model, and sends real input, which the page sees as trusted.
A camera films the page; the stage then draws the cursor, click ripples, key badges,
captions, chapters, and zooms over the footage, on the take’s own clock.

```yaml
title: "notes: a tour"
url: http://127.0.0.1:47321/
video: { backend: chrome }
targets: targets.yaml        # names to selectors and readiness waits, one file per app
server: { run: node serve.mjs site 47321, ready: "http://127.0.0.1:47321/" }
window: { width: 1000, height: 620 }
steps:
  - chapter: Browse
    caption: Rest on a link and its tooltip says where it goes.
    hover: nav(Notes)
    wait: tip(Notes)         # a wait in the target map; every action waits for one
  - click: nav(Notes)
    wait: page(Notes)
  - scroll: { over: notes, by: 520 }
  - click: search
  - type: zoom
  - key: Enter
    zoom: { to: detail }
```

`make` runs the take, renders the master, delivers, and runs nine checks: every wait
resolved, every input arrived trusted, no busy state was filmed in a hold or anywhere
else, the master changes exactly where the stage does, the cursor is on its target at
each click, no caption covers the cursor or a target and each stays long enough to read,
no visible text names this machine, its user, or its paths, and the web MP4 has the
level and colour tags its profile sets. The thresholds are settings (`verify.*`,
`captions.min_seconds`, `hygiene.*`).
The camera is the screencast by default; `video.camera.name: stepped` films on a virtual
clock instead, slower but with every frame.
[`examples/chrome/`](examples/chrome/) is a complete example with a static site, and
`vidtk make --dry-run` checks a scenario from its file alone.
`vidtk audit out/demo.take` lists, for each step, the busy states the page showed and the
requests it made again, filmed or not; `audit.ignore` names requests that are not reads,
such as an event stream.

## Encoding Profiles

| Profile | For |
| --- | --- |
| `master` | `verify`, archive, deriving the others: lossless RGB, sRGB tagged |
| `web` (default) | Sharing anywhere: H.264 that every player and hardware decoder accepts, tagged BT.709 |
| `gif` | Where only an image plays: a palette GIF at a rate GIF delays can express |
| `webp` | Pages that take an animated image: animated WebP, a fraction of a GIF’s size |
| `still` | Reduced motion and fallbacks: one frame as PNG, the last by default |

Every value behind them, from frame rate and scale to CRF, palette, and quality, is a
setting. The [encoding guide](docs/encoding-guide.md) gives each one’s default, a typical
range, how to choose it, and measured sizes, and covers size budgets (`--max-bytes`).

## Receipts

Each take and each delivered video has a JSON receipt beside it: what ran, each
command’s exit status and wall time, the encoder settings, and the stream’s tags.
A receipt also records its provenance: vidtk’s version, the Git commit of the
scenario’s repository and whether its tree was dirty, and the SHA-256 of every source
and output.
It holds no absolute path: outputs are named relative to the receipt, and the scenario
relative to its repository’s root.

## Agent Skill

`vidtk skill install` writes the skill to `.agents/skills/vidtk/` and
`.claude/skills/vidtk/` in the current project, or under your home directory with
`--user`. It replaces only a bundle vidtk installed, and changes nothing when run again.
The skill itself is [`skills/vidtk/SKILL.md`](skills/vidtk/SKILL.md).

## Development

See the [development guide](docs/development.md), the
[supply-chain policy](SUPPLY-CHAIN-SECURITY.md), and
[publishing](docs/publishing.md).
The design of the terminal pipeline is in
[its plan](docs/project/specs/active/plan-2026-10-04-cli-animate.md), and the survey
of about 45 tools behind it in
[the research brief](docs/project/research/research-2026-10-04-terminal-demo-recordings.md).

vidtk began as [fdu](https://github.com/jlevy/fdu)’s `packages/cli-animate`, whose
history this repository keeps.

## License

[MIT](LICENSE)

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
