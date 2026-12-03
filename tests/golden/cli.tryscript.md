---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
---
# vidtk command line

The contract every command keeps: grouped help, exit 0 for success, 1 for a failed check
or an unexpected error, and 2 for a usage or environment error, with errors on stderr
(as JSON with `--json`) and stdout left clean.

# Test: help groups the commands and hides the in-PTY driver

```console
$ vidtk --help
Usage: vidtk [options] [command]

Make verified demo and documentation videos of software in the formats each
channel needs: run them for real, render, check every frame, and deliver

Options:
  -V, --version                      output the version number
  --json                             print results as JSON on stdout
  --quiet                            print only results and errors
  --verbose                          print more detail, and each program run
  --debug                            as --verbose, and how each program ended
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
  deliver [options] <master>         derive another delivery (web MP4, GIF,
                                     WebP, WebM, still) from a kept master

Channels:
  channels [channel]                 list the channel profiles, or show one
                                     profile’s values and why
  guide [topic]                      list the guides; `guide <topic>` prints
                                     one, such as a channel (`vidtk channels`),
                                     github, or encoding

Viewing:
  serve [options] <input>            serve the replay page for a cast, or the
                                     stage for a GUI take, on localhost
  calibrate [options] [scenario]     check whether a GUI capture observes known
                                     motion and blank-frame controls
  audit [options] <take>             list what a GUI take waited on, by step:
                                     busy states, repeated requests, and what
                                     its frames show

Publishing:
  prepare [options] <scenario>       copy a demo’s deliveries to a
                                     content-addressed set with its manifest,
                                     and print the steps that publish it
  embed [options] [base-url]         print the README embed of a prepared set;
                                     --write puts it in the README’s demo block
                                     and writes the declaration
  check [options] [base-url]         check the README embeds the declared demo
                                     sets and Git tracks no demo media; with a
                                     base URL or --remote, read each set from
                                     its host, all or none
  referenced [options] <file...>     list the demo sets the files name where a
                                     reader sees them; --unreferenced lists the
                                     files of known sets none of them names, to
                                     prune

Setup:
  settings [options] [file]          list every setting with its value and
                                     source (flag, file, channel, or default)
  schema [options]                   print the scenario JSON Schema
                                     (schemas/scenario.schema.json)
  doctor                             report the external programs and assets the
                                     pipeline needs
  fonts                              fetch the pinned terminal font and verify
                                     it by SHA-256
  skill                              print the agent skill (SKILL.md); `skill
                                     install` installs it for agents

Pipeline: take → render a lossless master → verify → deliver; `make` runs it all.
Channels: `vidtk channels` lists them; `make --channel <name>` makes what one needs,
and `vidtk guide <name>` says how to host and embed it.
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
  --channel <name>     apply a channel profile under the file and the flags
                       (`vidtk channels` lists them) (choices: "github-readme",
                       "docs-site", "npm", "pypi", "landing-page", "x",
                       "linkedin", "youtube", "bluesky", "slack", "discord",
                       "release-notes", "slides")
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
  bluesky        Bluesky
  discord        Discord
  docs-site      Documentation Site
  encoding       Encoding Guide
  github-readme  GitHub README
  github         Publishing a Demo to a GitHub README
  gui            Filming a Web GUI
  landing-page   Product or Landing Page
  linkedin       LinkedIn
  npm            npm Package Page
  pypi           PyPI Project Page
  release-notes  Release Notes
  slack          Slack
  slides         Slides
  x              X
  youtube        YouTube

Print one with `vidtk guide <topic>`.
? 0
```

```console
$ vidtk guide --json
[
  {
    "topic": "bluesky",
    "title": "Bluesky"
  },
  {
    "topic": "discord",
    "title": "Discord"
  },
  {
    "topic": "docs-site",
    "title": "Documentation Site"
  },
  {
    "topic": "encoding",
    "title": "Encoding Guide"
  },
  {
    "topic": "github-readme",
    "title": "GitHub README"
  },
  {
    "topic": "github",
    "title": "Publishing a Demo to a GitHub README"
  },
  {
    "topic": "gui",
    "title": "Filming a Web GUI"
  },
  {
    "topic": "landing-page",
    "title": "Product or Landing Page"
  },
  {
    "topic": "linkedin",
    "title": "LinkedIn"
  },
  {
    "topic": "npm",
    "title": "npm Package Page"
  },
  {
    "topic": "pypi",
    "title": "PyPI Project Page"
  },
  {
    "topic": "release-notes",
    "title": "Release Notes"
  },
  {
    "topic": "slack",
    "title": "Slack"
  },
  {
    "topic": "slides",
    "title": "Slides"
  },
  {
    "topic": "x",
    "title": "X"
  },
  {
    "topic": "youtube",
    "title": "YouTube"
  }
]
? 0
```

```console
$ vidtk guide github | head -3; vidtk guide nope; echo "exit $?"
# Publishing a Demo to a GitHub README

A README image is seen in three places: on github.com, on npm, and on PyPI. This guide
✗ error: no guide named nope; the guides are bluesky, discord, docs-site, encoding, github-readme, github, gui, landing-page, linkedin, npm, pypi, release-notes, slack, slides, x, youtube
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

# Test: calibration requires a fresh capture destination or a retained control

```console
$ vidtk --json calibrate app.yaml 2>&1 >/dev/null
{"error":"use calibrate <scenario> --out <fresh-dir> or calibrate --from <dir>"}
? 2
```

# Test: a missing input is reported on stderr, as JSON with --json, before any program is needed

```console
$ vidtk --json verify missing.cast missing.mp4 2>&1 >/dev/null
{"error":"cast not found: missing.cast"}
? 2
```

# Test: deliver refuses a master that is not there, before any program is needed

```console
$ vidtk deliver missing.mp4 -o out.mp4 --profile gif
✗ error: master not found: missing.mp4
? 2
```

# Test: a file that is not an asciicast is input to fix, not a crash

Only an error vidtk did not expect exits 1, the code a failed check uses
(`tests/cli-core.test.ts` pins each case); `--verbose` adds the stack and every cause.

```console
$ printf 'not json\n' > bad.cast && printf 'x' > bad.mp4
? 0
```

```console
$ vidtk verify bad.cast bad.mp4 2>&1
✗ error: not an asciicast: line 1 is not JSON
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
