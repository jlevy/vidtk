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

Make verified demo videos of terminal sessions: run them for real, render, and
check every frame

Options:
  -V, --version                     output the version number
  --json                            print results as JSON on stdout
  --quiet                           print only results and errors
  --verbose                         print more detail
  --color <when>                    colorize output (choices: "auto", "always",
                                    "never", default: "auto")
  -h, --help                        display help for command

Pipeline:
  make [options] <scenario>         take, render, verify, and deliver in one
                                    step
  take [options] <scenario>         run a scenario for real and write its cast
                                    and receipt
  render [options] <cast>           capture a cast through the stage page and
                                    deliver one profile
  verify [options] <cast> <master>  check a lossless master frame-exactly
                                    against its cast
  deliver [options] <master>        derive another delivery (web MP4, GIF, WebP,
                                    WebM, still) from a kept master

Viewing:
  serve [options] <cast>            serve the replay page for a cast on
                                    localhost

Publishing:
  prepare [options] <scenario>      copy a demo’s deliveries to a
                                    content-addressed set with its manifest, and
                                    print the steps that publish it
  embed [options] [base-url]        print the README embed of a prepared set;
                                    --write puts it in the README’s demo block
                                    and writes the declaration
  check [options] [base-url]        check the README embeds the declared demo
                                    sets and Git tracks no demo media; with a
                                    base URL or --remote, read each set from its
                                    host, all or none
  referenced [options] <file...>    list the demo sets the files name where a
                                    reader sees them; --unreferenced lists the
                                    files of known sets none of them names, to
                                    prune

Setup:
  settings [options] [file]         list every setting with its value and source
                                    (flag, file, or default)
  doctor                            report the external programs and assets the
                                    pipeline needs
  guide [topic]                     list the guides; `guide <topic>` prints one,
                                    such as github or encoding
  fonts                             fetch the pinned terminal font and verify it
                                    by SHA-256
  skill                             print the agent skill (SKILL.md); `skill
                                    install` installs it for agents

Pipeline: take → render a lossless master → verify → deliver; `make` runs it all.
Publishing loop: prepare → upload the set to any host → check <base-url> →
embed --write → commit; later, `referenced --unreferenced` lists old sets to
prune. vidtk talks to no host: prepare prints each step as a command, and
`vidtk guide github` gives the gh ones.
Guides: `vidtk guide` lists them, such as `vidtk guide github`.
Agents: `vidtk skill` prints the workflow; `vidtk skill install` installs it.
? 0
```

# Test: prepare’s help states the publishing loop

```console
$ vidtk prepare --help
Usage: vidtk prepare [options] <scenario>

copy a demo’s deliveries to a content-addressed set with its manifest, and print
the steps that publish it

Arguments:
  scenario             the scenario `make` delivered from; it names the files
                       and holds settings

Options:
  --out <dir>          where `make` wrote the deliveries; the set goes in its
                       sets/ (default: "out")
  --base-url <url>     where the set will be served, for the printed steps
  --release-url <url>  a GitHub release’s page, for gh steps
                       (https://github.com/<owner>/<repo>/releases/tag/<tag>)
  --repo <owner/repo>  with --tag: the GitHub release, for gh steps
  --tag <tag>          with --repo: the release’s tag
  --release <label>    a label the declaration keeps, such as a tag (default:
                       the tag)
  --set <path=value>   set any setting, repeatable (`vidtk settings` lists them)
                       (default: [])
  -h, --help           display help for command

Publishing loop: prepare → upload the set to any host → check <base-url> →
embed --write → commit; later, `referenced --unreferenced` lists old sets to
prune. vidtk talks to no host: prepare prints each step as a command, and
`vidtk guide github` gives the gh ones.
? 0
```

# Test: guide lists the topics shipped with the package, and prints one

```console
$ vidtk guide
  encoding  Encoding Guide
  github    Publishing a Demo to a GitHub README

Print one with `vidtk guide <topic>`.
? 0
```

```console
$ vidtk guide --json
[
  {
    "topic": "encoding",
    "title": "Encoding Guide"
  },
  {
    "topic": "github",
    "title": "Publishing a Demo to a GitHub README"
  }
]
? 0
```

```console
$ vidtk guide github | head -3; vidtk guide nope; echo "exit $?"
# Publishing a Demo to a GitHub README

A README image is seen in three places: on github.com, on npm, and on PyPI.
✗ error: no guide named nope; the guides are encoding, github
exit 2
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
