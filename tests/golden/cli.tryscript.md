---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk command line

The contract every command keeps: grouped help, exit 0 for success, 1 for a failed
check, and 2 for a usage or environment error, with errors on stderr (as JSON with
`--json`) and stdout left clean.

# Test: help groups the commands and hides the in-PTY driver

```console
$ vidtk --help
Usage: vidtk [options] [command]

Make verified demo videos of terminal sessions and web GUIs: run them for real,
render, and check every frame

Options:
  -V, --version                      output the version number
  --json                             print results as JSON on stdout
  --quiet                            print only results and errors
  --verbose                          print more detail
  --color <when>                     colorize output (choices: "auto", "always",
                                     "never", default: "auto")
  -h, --help                         display help for command

Pipeline:
  make [options] <scenario>          take, render, verify, and deliver in one
                                     step
  take [options] <scenario>          run a scenario for real and write what it
                                     recorded, with its receipt
  render [options] <input>           capture a cast or a GUI take through its
                                     stage page and deliver one profile
  verify [options] <input> <master>  check a master frame-exactly against its
                                     cast, or a GUI take with every check
  deliver [options] <master>         derive another delivery (web MP4, animated
                                     GIF or WebP) from a kept master

Viewing:
  serve [options] <input>            serve the replay page for a cast, or the
                                     stage for a GUI take, on localhost
  audit [options] <take>             list what a GUI take waited on: busy states
                                     and repeated requests, by step

Setup:
  settings [options] [file]          list every setting with its value and
                                     source (flag, file, or default)
  schema [options]                   print the scenario JSON Schema
                                     (schemas/scenario.schema.json)
  doctor                             report the external programs and assets the
                                     pipeline needs
  fonts                              fetch the pinned terminal font and verify
                                     it by SHA-256
  skill                              print the agent skill (SKILL.md); `skill
                                     install` installs it for agents

Pipeline: take → render a lossless master → verify → deliver; `make` runs it all.
Agents: `vidtk skill` prints the workflow; `vidtk skill install` installs it.
? 0
```

# Test: a bad command or option is a usage error

```console
$ vidtk bogus
error: unknown command 'bogus'
(add --help for usage)
? 2
```

```console
$ vidtk render --fps x a.cast 2>&1
error: option '--fps <n>' argument 'x' is invalid. expected a positive integer, got x
(add --help for usage)
? 2
```

# Test: a missing input is reported on stderr, as JSON with --json, before any program is needed

```console
$ vidtk --json verify missing.cast missing.mp4 2>&1 >/dev/null
{"error":"cast not found: missing.cast"}
? 2
```

# Test: an invalid scenario names each bad field

```console
$ printf 'terminal: {cols: 5}\ncolums: 3\nsteps:\n  - run: ls\n    comment: hi\n' > bad.yaml
? 0
```

```console
$ vidtk take bad.yaml 2>&1
✗ error: bad.yaml: invalid scenario
  terminal.cols: Too small: expected number to be >=20
  steps.0: a step needs exactly one of `run` or `comment`
  (top level): Unrecognized key: "colums"
? 2
```
