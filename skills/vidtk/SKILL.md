---
name: vidtk
description: >-
  Make verified demo and documentation videos of software, in the formats each channel
  needs: a README GIF or WebP, a docs-site or landing-page video, a package page, a
  social video for X, LinkedIn, YouTube, or Bluesky, a Slack or Discord clip, release
  notes, or slides. Use when asked for a demo video, documentation video, docs video,
  screencast, terminal recording, web app walkthrough, README GIF, or social video, or
  to show how fast a command or a page really responds.
---
# vidtk

vidtk runs a scripted demo for real, records it, renders a lossless master, checks the
master frame by frame against the recording, and only then derives each delivery.
This version films terminal programs (command-line tools and TUIs) and web GUIs driven
in headless Chrome or in a native macOS window.
The CLI documents itself, so read it rather than guessing.

## Run It

Use an installed `vidtk` when there is one.
From a vidtk checkout, run `npm ci` and `npm run build`, then use
`node dist/src/cli/bin.cjs` in place of `vidtk`. For a submodule checkout, build inside
the submodule and use the path to its entry point from the consuming repository.
If the pinned version is on npm, you can run it without a checkout:

```sh
if command -v vidtk >/dev/null 2>&1; then vidtk doctor
else npx --yes vidtk-cli@0.1.1 doctor; fi
```

`vidtk doctor` names each program the pipeline needs, whether it is there, and how to
install what is missing.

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

1. Write a scenario: a YAML file of steps, each a `run` (a command, typed and then run
   for real) or a `comment` (narration).
   Unknown keys are errors that name the field.
   For a web GUI, `vidtk guide gui` gives the scenario and its target map.

   ```yaml
   title: "mytool: a first look"
   terminal: { cols: 100, rows: 30 }
   steps:
     - comment: "# What mytool does, in one line."
     - run: mytool --help
       hold: 1.5
   ```

2. Pick the channel with `vidtk channels`, then `vidtk make demo.yaml --channel <name>`.
   Any value a channel sets can be overridden with `--set <path>=<value>` or in the
   scenario.

3. Watch it with `vidtk serve out/demo.cast` (`out/demo.take` for a GUI take), or open
   the delivered files.

4. Follow `vidtk guide <name>` to host and embed it.
   vidtk talks to no host: it prints each upload or delete as a command and runs none.
   Those change what people can see, so get the user’s yes first.

Add `--json` to any command for machine-readable results.
Exit 1 means a check failed or something unexpected went wrong (rerun with `--verbose`
for the cause); 2, a usage or environment error.

## Done When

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
