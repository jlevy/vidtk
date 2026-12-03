---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
  - ../fixtures/publish
patterns:
  PORT: '\d{2,5}'
---
# vidtk prepare, check, embed, and referenced

The publishing loop, against a local host: `prepare` copies a demo’s deliveries to a
content-addressed set and prints the steps that publish it; `check` reads a set back
from a base URL, all or none; `embed --write` points the README at it; `referenced`
lists the sets a README names, and the ones to prune. vidtk talks to no host itself.

`with-assets <dir> <command>` (`tests/fixtures/publish/asset-server.mjs`) serves `<dir>`
on 127.0.0.1 the way GitHub serves a release asset, a 302 to an
`application/octet-stream` attachment, and runs the command with `$ASSETS` set to the
server’s origin. `fake-deliveries` writes the four files `make` delivers, with receipts.

# Test: a repository with a demo made and a place for it in the README

```console
$ git init -q . && printf '# Demo project\n\nIntro.\n\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n\nMore.\n' > README.md && printf 'title: "demo: a first look"\nsteps:\n  - run: ls\n' > demo.yaml && fake-deliveries out demo && mkdir host && git add README.md demo.yaml && git commit -qm start && ls out
demo.gif
demo.gif.json
demo.mp4
demo.mp4.json
demo.png
demo.png.json
demo.webp
demo.webp.json
? 0
```

# Test: prepare names the set by its bytes and prints the GitHub steps

```console
$ vidtk prepare demo.yaml --repo owner/demo --tag demos
prepared set 443c1d0d726e of demo in out/sets
  demo-443c1d0d726e.webp      82 B  written
  demo-443c1d0d726e.gif       92 B  written
  demo-443c1d0d726e.png       54 B  written
  demo-443c1d0d726e.mp4      138 B  written
  demo-443c1d0d726e.json     693 B  written
the <img> shows the gif: the GIF is within its budget

Next steps (vidtk runs none of them):
1. upload: attach the files to the release; their names are new, so no --clobber
   gh release upload demos out/sets/demo-443c1d0d726e.webp out/sets/demo-443c1d0d726e.gif out/sets/demo-443c1d0d726e.png out/sets/demo-443c1d0d726e.mp4 out/sets/demo-443c1d0d726e.json --repo owner/demo
2. check-and-embed: read every file back from the host, all or none, by size and SHA-256; only if that passes, point README.md at the set and write docs/demos/demo.json
   vidtk check https://github.com/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json --settings demo.yaml && vidtk embed https://github.com/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json --write --settings demo.yaml --release demos
3. commit: commit the README and the declaration together
   git add README.md docs/demos/demo.json && git commit -m 'Show demo set demo-443c1d0d726e'
4. list-unreferenced: later, once that commit is pushed: list the files no README names; name every README that keeps a set, an open branch’s too, in this one command
   gh release view demos --repo owner/demo --json assets --jq '.assets[].name' | vidtk referenced README.md --unreferenced - --settings demo.yaml
5. prune: for each name the list prints
   gh release delete-asset demos <name> --repo owner/demo --yes
? 0
```

# Test: preparing the same bytes again writes nothing

```console
$ vidtk prepare demo.yaml --repo owner/demo --tag demos | head -7
prepared set 443c1d0d726e of demo in out/sets
  demo-443c1d0d726e.webp      82 B  unchanged
  demo-443c1d0d726e.gif       92 B  unchanged
  demo-443c1d0d726e.png       54 B  unchanged
  demo-443c1d0d726e.mp4      138 B  unchanged
  demo-443c1d0d726e.json     693 B  unchanged
the <img> shows the gif: the GIF is within its budget
? 0
```

# Test: --debug prints each program vidtk runs, ready to paste, and how it ended

`referenced` runs Git to find the repository the README is in.

```console
$ vidtk --debug referenced README.md --unreferenced out/sets 2>&1 >/dev/null
+ git -C [CWD] rev-parse --show-toplevel
  → exit 0
warning: README.md name no demo set, so every known set is listed: check that these are the files that embed the demo
? 0
```

# Test: with any other host, the steps vidtk cannot know are left to the caller

```console
$ vidtk prepare demo.yaml --base-url https://demos.example.com/v/ --json > prepared.json && node -e 'console.log(JSON.stringify(JSON.parse(require("fs").readFileSync("prepared.json", "utf8")).next, null, 2))'
[
  {
    "step": "upload",
    "command": null,
    "what": "put each file where https://demos.example.com/v/<name> serves it: out/sets/demo-443c1d0d726e.webp, out/sets/demo-443c1d0d726e.gif, out/sets/demo-443c1d0d726e.png, out/sets/demo-443c1d0d726e.mp4, out/sets/demo-443c1d0d726e.json"
  },
  {
    "step": "check-and-embed",
    "command": "vidtk check https://demos.example.com/v/ --manifest out/sets/demo-443c1d0d726e.json --settings demo.yaml && vidtk embed https://demos.example.com/v/ --manifest out/sets/demo-443c1d0d726e.json --write --settings demo.yaml",
    "what": "read every file back from the host, all or none, by size and SHA-256; only if that passes, point README.md at the set and write docs/demos/demo.json"
  },
  {
    "step": "commit",
    "command": "git add README.md docs/demos/demo.json && git commit -m 'Show demo set demo-443c1d0d726e'",
    "what": "commit the README and the declaration together"
  },
  {
    "step": "list-unreferenced",
    "command": "vidtk referenced README.md --unreferenced out/sets --settings demo.yaml",
    "what": "later, once that commit is pushed: list the files no README names; name every README that keeps a set, an open branch’s too, in this one command"
  },
  {
    "step": "prune",
    "command": null,
    "what": "delete each file the list names from the host"
  }
]
? 0
```

# Test: a set name is never given other bytes

```console
$ cp out/sets/demo-443c1d0d726e.png keep.png && printf 'x' >> out/sets/demo-443c1d0d726e.png && vidtk prepare demo.yaml; echo "exit $?"; cp keep.png out/sets/demo-443c1d0d726e.png
✗ error: out/sets/demo-443c1d0d726e.png already exists with other bytes; a set's names are never reused, so remove it only if nothing has published it
exit 2
? 0
```

# Test: the host has none of the set, so the chained embed never runs

```console
$ with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json && vidtk embed $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json --write --settings demo.yaml'; echo "exit $?"; git status --short README.md docs
demo checks failed:
- out/sets/demo-443c1d0d726e.json: none of the set's 5 files is at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/: upload them, then check again
out/sets/demo-443c1d0d726e.json: absent at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✗ demo-443c1d0d726e.webp  HTTP 404 text/plain after a redirect
  ✗ demo-443c1d0d726e.gif  HTTP 404 text/plain after a redirect
  ✗ demo-443c1d0d726e.png  HTTP 404 text/plain after a redirect
  ✗ demo-443c1d0d726e.mp4  HTTP 404 text/plain after a redirect
  ✗ demo-443c1d0d726e.json  HTTP 404 text/plain after a redirect
exit 1
? 0
```

# Test: a host holding part of the set fails

```console
$ cp out/sets/demo-443c1d0d726e.webp out/sets/demo-443c1d0d726e.png host/ && with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json'
demo checks failed:
- out/sets/demo-443c1d0d726e.json: http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/ holds 2 of the set's 5 files, and a README pointed at it would show a broken embed; missing: demo-443c1d0d726e.gif, demo-443c1d0d726e.mp4, demo-443c1d0d726e.json
out/sets/demo-443c1d0d726e.json: partial at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✓ demo-443c1d0d726e.webp  HTTP 200 application/octet-stream after a redirect
  ✗ demo-443c1d0d726e.gif  HTTP 404 text/plain after a redirect
  ✓ demo-443c1d0d726e.png  HTTP 200 application/octet-stream after a redirect
  ✗ demo-443c1d0d726e.mp4  HTTP 404 text/plain after a redirect
  ✗ demo-443c1d0d726e.json  HTTP 404 text/plain after a redirect
note: out/sets/demo-443c1d0d726e.json: demo-443c1d0d726e.webp, demo-443c1d0d726e.png are served as application/octet-stream: pypi-camo refuses any type but image/*, so a PyPI page would not show it
? 1
```

# Test: a file with other bytes fails, though every name and size is right

```console
$ cp out/sets/demo-443c1d0d726e.* host/ && printf 'X' | dd of=host/demo-443c1d0d726e.gif bs=1 seek=20 conv=notrunc 2>/dev/null && with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json'
demo checks failed:
- out/sets/demo-443c1d0d726e.json: http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/demo-443c1d0d726e.gif has sha256 4f56f5223cbdb4327bfc4d657afd2ec058c940024a7e4d03225a38f6694858ab, not 08d8c5659ea329bca875927217a6f747bd8d46e5ac6e561ccff2afad4118d152
out/sets/demo-443c1d0d726e.json: mismatch at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✓ demo-443c1d0d726e.webp  HTTP 200 application/octet-stream after a redirect
  ✗ demo-443c1d0d726e.gif  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.png  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.mp4  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.json  HTTP 200 application/octet-stream after a redirect
note: out/sets/demo-443c1d0d726e.json: demo-443c1d0d726e.webp, demo-443c1d0d726e.png are served as application/octet-stream: pypi-camo refuses any type but image/*, so a PyPI page would not show it
? 1
```

# Test: the whole set, behind the redirect, passes, and only then is the README written

```console
$ cp out/sets/demo-443c1d0d726e.* host/ && with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json && vidtk embed $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-443c1d0d726e.json --write --settings demo.yaml --release demos'
demo checks passed: out/sets/demo-443c1d0d726e.json
out/sets/demo-443c1d0d726e.json: complete at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✓ demo-443c1d0d726e.webp  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.gif  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.png  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.mp4  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.json  HTTP 200 application/octet-stream after a redirect
note: out/sets/demo-443c1d0d726e.json: demo-443c1d0d726e.webp, demo-443c1d0d726e.gif, demo-443c1d0d726e.png are served as application/octet-stream: pypi-camo refuses any type but image/*, so a PyPI page would not show it
embedded set 443c1d0d726e of demo in README.md
wrote docs/demos/demo.json
? 0
```

```console
$ cat README.md docs/demos/demo.json
# Demo project

Intro.

<!-- vidtk:demo -->
<picture><source media="(prefers-reduced-motion: reduce)" srcset="http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/demo-443c1d0d726e.png"><source srcset="http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/demo-443c1d0d726e.webp" type="image/webp"><img src="http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/demo-443c1d0d726e.gif" alt="demo: a first look"></picture>

[Watch the demo as an MP4 video](http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/demo-443c1d0d726e.mp4)

<!-- /vidtk:demo -->

More.
{
  "assets": {
    "gif": {
      "name": "demo-443c1d0d726e.gif",
      "sha256": "08d8c5659ea329bca875927217a6f747bd8d46e5ac6e561ccff2afad4118d152",
      "size": 92
    },
    "still": {
      "name": "demo-443c1d0d726e.png",
      "sha256": "023a704d48f909589177025d43510de8d1cd8c4e38ab2580948b952e3d7a239a",
      "size": 54
    },
    "video": {
      "name": "demo-443c1d0d726e.mp4",
      "sha256": "76c4d46a3b70bb74df47e64390c5953bfbd535f953a465cfab0e43d749b45459",
      "size": 138
    },
    "webp": {
      "name": "demo-443c1d0d726e.webp",
      "sha256": "35402aa4461b9939b1926264299f5116aee29dbf87fc0e9fa690cf412e977be6",
      "size": 82
    }
  },
  "base_url": "http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/",
  "release": "demos",
  "set": "443c1d0d726e"
}
? 0
```

# Test: the committed declaration and README agree, offline and against the host

```console
$ git add README.md docs && git commit -qm 'Show demo set demo-443c1d0d726e' && vidtk check && with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/'
demo checks passed: docs/demos/demo.json
demo checks passed: docs/demos/demo.json
docs/demos/demo.json: complete at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✓ demo-443c1d0d726e.webp  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.gif  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.png  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.mp4  HTTP 200 application/octet-stream after a redirect
  ✓ demo-443c1d0d726e.json  HTTP 200 application/octet-stream after a redirect
note: docs/demos/demo.json: demo-443c1d0d726e.webp, demo-443c1d0d726e.gif, demo-443c1d0d726e.png are served as application/octet-stream: pypi-camo refuses any type but image/*, so a PyPI page would not show it
? 0
```

# Test: check fails on demo media in Git and on a reference outside the block

```console
$ git add -f out/sets/demo-443c1d0d726e.png && printf '\nSee ![still](demo.png).\n' >> README.md && vidtk check; echo "exit $?"; git rm -q --cached out/sets/demo-443c1d0d726e.png && git checkout -q README.md
demo checks failed:
- README.md names demo.png outside its <!-- vidtk:demo --> block; name the demo only there, where vidtk embed --write keeps it current
- out/sets/demo-443c1d0d726e.png is tracked by Git, but docs/demos/demo.json serves the demo from its host: keep demo media out of the repository (`git rm --cached out/sets/demo-443c1d0d726e.png`)
exit 1
? 0
```

# Test: embed prints the block, and refuses a README with no place for it

```console
$ vidtk embed https://demos.example.com/v/ --manifest out/sets/demo-443c1d0d726e.json --settings demo.yaml
<!-- vidtk:demo -->
<picture><source media="(prefers-reduced-motion: reduce)" srcset="https://demos.example.com/v/demo-443c1d0d726e.png"><source srcset="https://demos.example.com/v/demo-443c1d0d726e.webp" type="image/webp"><img src="https://demos.example.com/v/demo-443c1d0d726e.gif" alt="demo: a first look"></picture>

[Watch the demo as an MP4 video](https://demos.example.com/v/demo-443c1d0d726e.mp4)

<!-- /vidtk:demo -->
? 0
```

```console
$ printf '# Other\n' > OTHER.md && vidtk embed https://demos.example.com/v/ --manifest out/sets/demo-443c1d0d726e.json --settings demo.yaml --set publish.readme=OTHER.md --write; echo "exit $?"
✗ error: OTHER.md has no <!-- vidtk:demo --> … <!-- /vidtk:demo --> block: put the two markers where the demo goes, then run this again. Nothing was written
exit 2
? 0
```

# Test: a new take is a new set; the old one is listed for pruning once nothing names it

```console
$ fake-deliveries out demo --take take-2 && vidtk prepare demo.yaml --quiet --json > /dev/null && cp out/sets/demo-ab591ffb823d.* host/ && with-assets host 'vidtk check --quiet $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-ab591ffb823d.json && vidtk embed $ASSETS/owner/demo/releases/download/demos/ --manifest out/sets/demo-ab591ffb823d.json --write --settings demo.yaml --release demos' && vidtk referenced README.md
demo checks passed: out/sets/demo-ab591ffb823d.json
out/sets/demo-ab591ffb823d.json: complete at http://127.0.0.1:[PORT]/owner/demo/releases/download/demos/
  ✓ demo-ab591ffb823d.webp  HTTP 200 application/octet-stream after a redirect
  ✓ demo-ab591ffb823d.gif  HTTP 200 application/octet-stream after a redirect
  ✓ demo-ab591ffb823d.png  HTTP 200 application/octet-stream after a redirect
  ✓ demo-ab591ffb823d.mp4  HTTP 200 application/octet-stream after a redirect
  ✓ demo-ab591ffb823d.json  HTTP 200 application/octet-stream after a redirect
note: out/sets/demo-ab591ffb823d.json: demo-ab591ffb823d.webp, demo-ab591ffb823d.gif, demo-ab591ffb823d.png are served as application/octet-stream: pypi-camo refuses any type but image/*, so a PyPI page would not show it
embedded set ab591ffb823d of demo in README.md
wrote docs/demos/demo.json
demo-ab591ffb823d
? 0
```

```console
$ vidtk referenced README.md --unreferenced out/sets
demo-443c1d0d726e.gif
demo-443c1d0d726e.json
demo-443c1d0d726e.mp4
demo-443c1d0d726e.png
demo-443c1d0d726e.webp
? 0
```

A host’s listing, as `gh release view --json assets` prints it, counts a set only when
its manifest is listed, so another project’s file is never offered:

```console
$ (ls host; echo other-0123456789ab.png; echo notes.txt) | vidtk referenced README.md --unreferenced -
warning: other-0123456789ab.png looks like set other-0123456789ab, but the listing lacks other-0123456789ab.json, other-0123456789ab.webp, other-0123456789ab.mp4, so it is not offered for pruning
demo-443c1d0d726e.gif
demo-443c1d0d726e.json
demo-443c1d0d726e.mp4
demo-443c1d0d726e.png
demo-443c1d0d726e.webp
? 0
```

# Test: attachments: each file has its own URL, which --url gives

GitHub names each attachment with an opaque id, so no file’s name is in its URL. The
stand-in serves `host/<id>` at `/user-attachments/assets/<id>`, behind a redirect and
typed by the file’s bytes, as GitHub’s storage is. Only the four members are uploaded:
with no base URL, the manifest has no URL, and `check` reads the members alone.

```console
$ fake-deliveries out demo --take take-3 && vidtk prepare demo.yaml --quiet --json > /dev/null && for m in webp:0a1b2c3d gif:1b2c3d4e png:2c3d4e5f mp4:3d4e5f6a; do cp out/sets/demo-954a36194f92.${m%%:*} host/${m#*:}; done && with-assets host 'A=$ASSETS/user-attachments/assets; U="--url webp=$A/0a1b2c3d --url gif=$A/1b2c3d4e --url still=$A/2c3d4e5f --url video=$A/3d4e5f6a"; vidtk check --quiet --manifest out/sets/demo-954a36194f92.json $U && vidtk embed --manifest out/sets/demo-954a36194f92.json $U --write --settings demo.yaml --release issue-12 && git add README.md docs && git commit -qm "Show demo set demo-954a36194f92" && vidtk check --quiet --remote'
demo checks passed: out/sets/demo-954a36194f92.json
out/sets/demo-954a36194f92.json: complete at its member URLs
  ✓ demo-954a36194f92.webp  HTTP 200 image/webp after a redirect
  ✓ demo-954a36194f92.gif  HTTP 200 image/gif after a redirect
  ✓ demo-954a36194f92.png  HTTP 200 image/png after a redirect
  ✓ demo-954a36194f92.mp4  HTTP 200 video/mp4 after a redirect
embedded set 954a36194f92 of demo in README.md
wrote docs/demos/demo.json
demo checks passed: docs/demos/demo.json
docs/demos/demo.json: complete at its member URLs
  ✓ demo-954a36194f92.webp  HTTP 200 image/webp after a redirect
  ✓ demo-954a36194f92.gif  HTTP 200 image/gif after a redirect
  ✓ demo-954a36194f92.png  HTTP 200 image/png after a redirect
  ✓ demo-954a36194f92.mp4  HTTP 200 video/mp4 after a redirect
? 0
```

```console
$ sed -n 5,9p README.md && cat docs/demos/demo.json
<!-- vidtk:demo -->
<picture><source media="(prefers-reduced-motion: reduce)" srcset="http://127.0.0.1:[PORT]/user-attachments/assets/2c3d4e5f"><source srcset="http://127.0.0.1:[PORT]/user-attachments/assets/0a1b2c3d" type="image/webp"><img src="http://127.0.0.1:[PORT]/user-attachments/assets/1b2c3d4e" alt="demo: a first look"></picture>

[Watch the demo as an MP4 video](http://127.0.0.1:[PORT]/user-attachments/assets/3d4e5f6a)

{
  "assets": {
    "gif": {
      "name": "demo-954a36194f92.gif",
      "sha256": "74dceaaa62f1168b35e7c5d72b2460b077780d27c8a4d609a45440bebf71b98e",
      "size": 92,
      "url": "http://127.0.0.1:[PORT]/user-attachments/assets/1b2c3d4e"
    },
    "still": {
      "name": "demo-954a36194f92.png",
      "sha256": "c0a0a5ff93bd353e5b9429a09a1cd449b1266bce1dfc9763afb5d001f130bf37",
      "size": 54,
      "url": "http://127.0.0.1:[PORT]/user-attachments/assets/2c3d4e5f"
    },
    "video": {
      "name": "demo-954a36194f92.mp4",
      "sha256": "d4cb8cbba6c0c1ec935262d618892926b8acddcd0465cced19e8182bdc4d4a50",
      "size": 138,
      "url": "http://127.0.0.1:[PORT]/user-attachments/assets/3d4e5f6a"
    },
    "webp": {
      "name": "demo-954a36194f92.webp",
      "sha256": "ae8c153a2e7209383be6907f101b0b702deb34dae8724a2de6d276b369cf1e6d",
      "size": 82,
      "url": "http://127.0.0.1:[PORT]/user-attachments/assets/0a1b2c3d"
    }
  },
  "release": "issue-12",
  "set": "954a36194f92"
}
? 0
```

# Test: referenced keeps a set its declared URLs name

No file name of the set is in the README, so `referenced` reads the committed declaration
for the members’ URLs:

```console
$ vidtk referenced README.md && vidtk referenced README.md --unreferenced out/sets | sed 's/[.].*//' | sort -u
demo-954a36194f92
demo-443c1d0d726e
demo-ab591ffb823d
? 0
```

# Test: a member with no URL is refused, and so is a --url that names no member

```console
$ vidtk embed --manifest out/sets/demo-954a36194f92.json --url webp=https://h.example/a --settings demo.yaml; echo "exit $?"; vidtk check --manifest out/sets/demo-954a36194f92.json --url poster=https://h.example/a; echo "exit $?"; vidtk check --url webp=https://h.example/a; echo "exit $?"
✗ error: demo-954a36194f92.gif (gif), demo-954a36194f92.png (still), demo-954a36194f92.mp4 (video) have no URL: give the base URL the set is served from, or each member its own with --url <member>=<url>
exit 2
✗ error: --url poster names no member of out/sets/demo-954a36194f92.json: name a member by its file name, or by its role (webp, gif, still, video) when one set is named
exit 2
✗ error: --url goes with --manifest: the committed declarations hold their own URLs
exit 2
? 0
```
