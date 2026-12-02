---
sandbox: true
env:
  NO_COLOR: "1"
path:
  - bin
  - ../fixtures/fake-gh
---
# vidtk publish and check

`publish` attaches a demo’s README files to a release, reads them back, and only then
writes the declaration and the README’s embed; `check` holds the README to the
declaration. These sessions run against a fake `gh` (`tests/fixtures/fake-gh/`) that
keeps its releases in `gh-state.json` and logs each call to `gh-calls.log`, so nothing
here touches GitHub.

# Test: a repository with a demo made and a place for it in the README

```console
$ git init -q . && printf '# Demo project\n\nIntro.\n\n<!-- vidtk:demo -->\n<!-- /vidtk:demo -->\n\nMore.\n' > README.md && printf 'title: "demo: a first look"\nsteps:\n  - run: ls\n' > demo.yaml && fake-deliveries out demo && ls out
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

```console
$ printf '{"releases": {"v1.0.0": {"assets": []}, "v2.0.0": {"isDraft": true, "assets": []}, "v3.0.0": {"isImmutable": true, "assets": []}}}' > gh-state.json
? 0
```

# Test: before publishing, check finds the empty block

```console
$ vidtk check
demo checks failed:
- README.md has a <!-- vidtk:demo --> block, but no declaration (docs/demos/{name}.yaml) names it: publish the demo, or remove the block
? 1
```

# Test: a dry run names the files and settings, and calls no gh

```console
$ vidtk publish demo.yaml --release v1.0.0 --dry-run
would publish demo.png, demo.webp, demo.gif, demo.mp4 (the <img> shows the gif: the GIF is within its budget)
and write docs/demos/demo.yaml and the <!-- vidtk:demo --> block in README.md
  video.gif.max_bytes       5242880
  publish.host              release
  publish.repo              null
  publish.issue             null
  publish.name              null
  publish.readme            README.md
  publish.declaration       docs/demos/{name}.yaml
  publish.marker            vidtk:{name}
  publish.width             800
  publish.alt               null
  publish.fallback          auto
  publish.link_text         Watch at full resolution
  publish.timeout           900
? 0
```

```console
$ test -e gh-calls.log && echo 'gh was called' || echo 'no gh call'
no gh call
? 0
```

# Test: publish uploads every file, reads them back, then declares and embeds them

```console
$ vidtk publish demo.yaml --release v1.0.0
reading release v1.0.0 of owner/demo
uploading demo.png, demo.webp, demo.gif, demo.mp4 to v1.0.0
reading v1.0.0 back
published to release v1.0.0 of owner/demo
  demo.png       54 B  uploaded
  demo.webp      82 B  uploaded
  demo.gif       92 B  uploaded
  demo.mp4      138 B  uploaded
the <img> shows the gif: the GIF is within its budget
wrote docs/demos/demo.yaml
updated the demo in README.md
? 0
```

```console
$ cat gh-calls.log
gh repo view --json nameWithOwner
gh release view v1.0.0 --repo owner/demo --json tagName,isDraft,isImmutable,assets
gh release upload v1.0.0 …/demo.png …/demo.webp …/demo.gif …/demo.mp4 --repo owner/demo
gh release view v1.0.0 --repo owner/demo --json tagName,isDraft,isImmutable,assets
? 0
```

```console
$ cat docs/demos/demo.yaml
# The README demo `vidtk publish` attached and read back: each asset, its URL, size,
# and SHA-256. `vidtk check` compares the README with it, and `vidtk check --release`
# the host. Rerun `vidtk publish` rather than editing it.
assets:
  gif:
    name: demo.gif
    sha256: 08d8c5659ea329bca875927217a6f747bd8d46e5ac6e561ccff2afad4118d152
    size: 92
    url: https://github.com/owner/demo/releases/download/v1.0.0/demo.gif
  still:
    name: demo.png
    sha256: 023a704d48f909589177025d43510de8d1cd8c4e38ab2580948b952e3d7a239a
    size: 54
    url: https://github.com/owner/demo/releases/download/v1.0.0/demo.png
  video:
    name: demo.mp4
    sha256: 76c4d46a3b70bb74df47e64390c5953bfbd535f953a465cfab0e43d749b45459
    size: 138
    url: https://github.com/owner/demo/releases/download/v1.0.0/demo.mp4
  webp:
    name: demo.webp
    sha256: 35402aa4461b9939b1926264299f5116aee29dbf87fc0e9fa690cf412e977be6
    size: 82
    url: https://github.com/owner/demo/releases/download/v1.0.0/demo.webp
fallback: gif
host: release
marker: vidtk:demo
readme: README.md
release: v1.0.0
repo: owner/demo
? 0
```

```console
$ cat README.md
# Demo project

Intro.

<!-- vidtk:demo -->
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="https://github.com/owner/demo/releases/download/v1.0.0/demo.png">
  <source type="image/webp" srcset="https://github.com/owner/demo/releases/download/v1.0.0/demo.webp">
  <img src="https://github.com/owner/demo/releases/download/v1.0.0/demo.gif" width="800" alt="demo: a first look">
</picture>

[Watch at full resolution](https://github.com/owner/demo/releases/download/v1.0.0/demo.mp4)

<!-- /vidtk:demo -->

More.
? 0
```

# Test: check passes offline and online

```console
$ vidtk check
demo checks passed: the README embeds docs/demos/demo.yaml's demo as declared, Git tracks no demo media
? 0
```

```console
$ vidtk check --release
reading release v1.0.0 of owner/demo
demo checks passed: the README embeds docs/demos/demo.yaml's demo as declared, Git tracks no demo media, and every host holds the declared bytes
? 0
```

# Test: publishing again uploads nothing

```console
$ : > gh-calls.log && vidtk publish demo.yaml --release v1.0.0 2>/dev/null && cat gh-calls.log
published to release v1.0.0 of owner/demo
  demo.png       54 B  already attached
  demo.webp      82 B  already attached
  demo.gif       92 B  already attached
  demo.mp4      138 B  already attached
the <img> shows the gif: the GIF is within its budget
docs/demos/demo.yaml is unchanged
README.md is unchanged
gh repo view --json nameWithOwner
gh release view v1.0.0 --repo owner/demo --json tagName,isDraft,isImmutable,assets
? 0
```

# Test: --json reports the same result as data

```console
$ vidtk --json publish demo.yaml --release v1.0.0 2>/dev/null
{
  "host": "release",
  "repo": "owner/demo",
  "release": "v1.0.0",
  "issue": null,
  "assets": [
    {
      "role": "still",
      "name": "demo.png",
      "url": "https://github.com/owner/demo/releases/download/v1.0.0/demo.png",
      "size": 54,
      "sha256": "023a704d48f909589177025d43510de8d1cd8c4e38ab2580948b952e3d7a239a",
      "action": "present"
    },
    {
      "role": "webp",
      "name": "demo.webp",
      "url": "https://github.com/owner/demo/releases/download/v1.0.0/demo.webp",
      "size": 82,
      "sha256": "35402aa4461b9939b1926264299f5116aee29dbf87fc0e9fa690cf412e977be6",
      "action": "present"
    },
    {
      "role": "gif",
      "name": "demo.gif",
      "url": "https://github.com/owner/demo/releases/download/v1.0.0/demo.gif",
      "size": 92,
      "sha256": "08d8c5659ea329bca875927217a6f747bd8d46e5ac6e561ccff2afad4118d152",
      "action": "present"
    },
    {
      "role": "video",
      "name": "demo.mp4",
      "url": "https://github.com/owner/demo/releases/download/v1.0.0/demo.mp4",
      "size": 138,
      "sha256": "76c4d46a3b70bb74df47e64390c5953bfbd535f953a465cfab0e43d749b45459",
      "action": "present"
    }
  ],
  "fallback": {
    "role": "gif",
    "reason": "the GIF is within its budget"
  },
  "draft": false,
  "declaration": {
    "path": "docs/demos/demo.yaml",
    "status": "unchanged"
  },
  "readme": {
    "path": "README.md",
    "status": "unchanged"
  },
  "marker": "vidtk:demo",
  "embed": "<!-- vidtk:demo -->\n<picture>\n  <source media=\"(prefers-reduced-motion: reduce)\" srcset=\"https://github.com/owner/demo/releases/download/v1.0.0/demo.png\">\n  <source type=\"image/webp\" srcset=\"https://github.com/owner/demo/releases/download/v1.0.0/demo.webp\">\n  <img src=\"https://github.com/owner/demo/releases/download/v1.0.0/demo.gif\" width=\"800\" alt=\"demo: a first look\">\n</picture>\n\n[Watch at full resolution](https://github.com/owner/demo/releases/download/v1.0.0/demo.mp4)\n\n<!-- /vidtk:demo -->",
  "warnings": []
}
? 0
```

# Test: a new recording is refused on a release that holds the old one

```console
$ fake-deliveries out demo --take take-2 && vidtk publish demo.yaml --release v1.0.0 2>&1
reading release v1.0.0 of owner/demo
✗ error: v1.0.0 already holds demo.png with other bytes, and publish never replaces an asset. To replace it, run `gh release delete-asset v1.0.0 demo.png --repo owner/demo`, then publish again
? 2
```

# Test: a draft release takes the files but gets no declaration

```console
$ vidtk publish demo.yaml --release v2.0.0 --set publish.declaration=docs/draft/{name}.yaml 2>/dev/null
published to the draft release v2.0.0 of owner/demo
  demo.png       54 B  uploaded
  demo.webp      82 B  uploaded
  demo.gif       92 B  uploaded
  demo.mp4      138 B  uploaded
the <img> shows the gif: the GIF is within its budget
not declared: v2.0.0 is a draft, so its assets are not public. Publish the release, then run vidtk publish again to write the declaration and the README.
? 1
```

```console
$ test -e docs/draft && echo 'declared' || echo 'nothing declared'
nothing declared
? 0
```

# Test: a published immutable release cannot take a file

```console
$ vidtk publish demo.yaml --release v3.0.0 2>&1
reading release v3.0.0 of owner/demo
✗ error: v3.0.0 is published and immutable, so no asset can be added to it: attach the demo to a release's draft before publishing it, or choose a mutable release
? 2
```

# Test: check names what strays from the declaration

```console
$ fake-deliveries out demo && cp README.md README.orig && sed 's|v1.0.0/demo.webp|v0.9.0/demo.webp|' README.orig > README.md && vidtk check
demo checks failed:
- README.md's demo <picture> must hold, in order, a <source media="(prefers-reduced-motion: reduce)" srcset="https://github.com/owner/demo/releases/download/v1.0.0/demo.png">, then a <source type="image/webp" srcset="https://github.com/owner/demo/releases/download/v1.0.0/demo.webp">, then an <img src="https://github.com/owner/demo/releases/download/v1.0.0/demo.gif"> with alt text
- README.md names https://github.com/owner/demo/releases/download/v0.9.0/demo.webp, which docs/demos/demo.yaml does not declare; it declares https://github.com/owner/demo/releases/download/v1.0.0/demo.webp
? 1
```

```console
$ printf '```html\n' > README.md && cat README.orig >> README.md && vidtk check
demo checks failed:
- README.md has no <!-- vidtk:demo --> … <!-- /vidtk:demo --> block: put the embed `vidtk publish` printed where the demo goes, or rerun it once the markers are there
? 1
```

```console
$ cp README.orig README.md && git add out/demo.gif && vidtk --json check | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); console.log(r.ok, r.problems.length); console.log(r.problems[0])'
false 1
out/demo.gif is tracked by Git, but docs/demos/demo.yaml hosts it on a release: keep demo media out of the repository (`git rm --cached out/demo.gif`)
? 0
```

```console
$ git rm -q --cached out/demo.gif && vidtk check
demo checks passed: the README embeds docs/demos/demo.yaml's demo as declared, Git tracks no demo media
? 0
```

# Test: check --release names a release that no longer holds the declared bytes

```console
$ node -e 'const fs = require("fs"); const s = JSON.parse(fs.readFileSync("gh-state.json")); s.releases["v1.0.0"].assets.pop(); s.releases["v1.0.0"].isDraft = true; fs.writeFileSync("gh-state.json", JSON.stringify(s))' && vidtk check --release 2>/dev/null
demo checks failed:
- docs/demos/demo.yaml: v1.0.0 is a draft, so its assets are not public: publish the release
- docs/demos/demo.yaml: v1.0.0: demo.mp4 is not attached
? 1
```

# Test: attachments need a gh that can attach, and an issue

```console
$ printf '{"version": "2.98.0"}' > gh-state.json && vidtk publish demo.yaml --host attachments --issue 12 2>&1
✗ error: --host attachments needs gh 2.99.0 or later, for `gh issue comment --attach`; found gh 2.98.0. Upgrade gh (`brew upgrade gh`, or https://cli.github.com), or publish to a release with --host release
? 2
```

```console
$ vidtk publish demo.yaml --host attachments 2>&1
✗ error: --host attachments needs --issue <number>, the issue whose comment holds the files
? 2
```

```console
$ vidtk publish demo.yaml --host attachments --issue 12 --release v1.0.0 2>&1
✗ error: --release is for --host release; attachments belong to an issue, named by --issue
? 2
```

# Test: a file publish did not get from vidtk is refused before any gh call

```console
$ : > gh-calls.log && printf 'GIF89a other' > out/demo.gif && vidtk publish demo.yaml --release v1.0.0; echo "exit $?, gh calls: $(wc -l < gh-calls.log | tr -d ' ')"
✗ error: out/demo.gif is not the file its receipt records (sha256 08d8c5659ea329bca875927217a6f747bd8d46e5ac6e561ccff2afad4118d152); make it again with `vidtk make`
exit 2, gh calls: 0
? 0
```
