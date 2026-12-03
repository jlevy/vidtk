# Publishing a Demo to a GitHub README

A README image is seen in three places: on github.com, on npm, and on PyPI. This guide
covers what to make for all three, where to host it, the embed, and the publishing loop
as `gh` commands. vidtk itself talks to no host: `vidtk prepare` prints these commands,
and you run them. The values in double braces in this file’s source are filled in from
vidtk’s defaults, and the embed from the code that writes it, when `vidtk guide github`
prints it.

## What to Make

```sh
vidtk make demo.yaml --gif --webp --still
```

- **Animated WebP as the image.** It is a third of the GIF’s size at the same rate on
  the terminal sample, and about 40% on the window sample (`vidtk guide encoding`,
  Measurements), and every current browser plays it.
- **A GIF as the fallback `<img>`.** github.com never downloads it, but npm and PyPI
  always show the fallback, so it is what package-page readers see.
  When the GIF is over `video.gif.max_bytes`, the still is the fallback instead
  (`publish.fallback`).
- **A still for reduced motion.** GitHub’s own pause control reaches only a bare GIF,
  never WebP or anything inside `<picture>`, so readers who prefer reduced motion get
  the still.
- **The MP4 as a link.** GitHub never plays a release asset inline, so the README links
  the MP4 under the image for readers who want full resolution.
- **Dark and light** are off by default.
  A `prefers-color-scheme` pair of sources doubles the media, so make one only when the
  app has both themes.

When one frame shows the value, as with search output or a diff, embed the still alone.
When a walkthrough runs over about 30 s, link the MP4 rather than animate it.

### Settings

The defaults are the WebP at {{video.webp.fps}} fps and quality {{video.webp.quality}},
the GIF at {{video.gif.fps}} fps, and the still from the take’s last frame
(`video.still.at` is `{{video.still.at}}`). The smooth choice, which Metabrowser’s
README demo uses, is a WebP at 60 fps, quality 90, and 1200 px, a GIF at 50 fps, and the
still from the first frame:

```sh
vidtk make demo.yaml --gif --webp --still --set video.webp.fps=60 \
  --set video.webp.quality=90 --set video.webp.width=1200 \
  --set video.gif.fps=50 --set video.still.at=0
```

The same values can sit in the scenario file, as `video: {webp: {fps: 60, …}}`. A
smoother image is a larger one: on the window sample, a 50 fps WebP at quality 90 was
twice the size of a 25 fps one at quality 80.

- **Width.** The README column is 838 CSS pixels on a desktop and 294–364 on phones.
  About 1.5 times the shown width keeps the image sharp: 1200 px for a full-column demo.
  Use 1600 px only for loops of about 12 s or less.
- **Length.** 6–20 s keeps the image within its budget at 25 fps.
- **Budget.** Aim for 3 MB; the default budget warns over 5 MiB, camo’s limit on a
  proxied image. The median of 18 surveyed animated README demos was about 1.35 MB, and
  only 3 were over 5 MB. 15 of 37 surveyed repositories lead with a still screenshot.

## Where to Host It

A delivery set is served from a base URL: each file’s name is appended to it.
Any host that serves files by name works.
A host that names each upload itself gives each file its own URL instead, which the
declaration records ([Attachments](#attachments)).

- **A GitHub release** takes no repository space, and github.com renders its asset URLs
  unproxied. Its base URL is `https://github.com/OWNER/REPO/releases/download/TAG/`. Keep
  the demo on a release of its own, such as `demos`, not on a version’s release: each
  new set is added to it, and old ones are pruned.
  A draft release’s assets are not public, so the release must be published.
  For a repository with immutable releases, create a separate release for each demo set.
  Upload the complete set before publishing the draft, and pass `--latest=false` to keep
  the product release marked as latest.
- **PyPI** shows every README image through pypi-camo, which refuses any response not
  typed `image/*`. A release asset is typed `application/octet-stream`, so a README that
  is also a PyPI page needs a host that serves images with their own types; `vidtk
  check` notes each image that PyPI would refuse.
  GitHub attachments are typed `image/*`, and each gets an opaque URL rather than a name
  under a base URL, which `--url` gives vidtk ([Attachments](#attachments)).
- **Git itself** is the wrong place: `vidtk check` fails when Git tracks demo media.

## The Embed

`vidtk embed` writes this between the `publish.marker` comments, and `vidtk check` fails
a README whose embed strays from it:

```html
{{embed}}
```

- The reduced-motion source comes first: a browser takes the first source that matches.
- URLs are absolute: npm and PyPI render the README away from the repository.
- Nothing wraps the `<picture>` in a link: rendered without a repository, GitHub moves
  the `<img>` out of a linked `<picture>`, which orphans the WebP source.
- `height`, `srcset` descriptors, `sizes`, `loading`, and `style` are left out: GitHub
  strips them or turns `height` into `max-height`.
- PyPI keeps `<picture>` but strips `<source>`, so it always shows the `<img>`.

## The Loop

Each recording is a new set with new names, so nothing a published README points at is
ever replaced. With the release as the host:

1. **Make and prepare.** `vidtk prepare demo.yaml --repo OWNER/REPO --tag demos` copies
   the deliveries to `out/sets/demo-<set id>.*` with their manifest, and prints the next
   five steps as commands.
   Each vidtk command in them carries `--settings demo.yaml`, so it reads the
   `publish.*` settings the set was prepared with.
   `--release-url https://github.com/OWNER/REPO/releases/tag/demos` says the same.
2. **Upload** the whole set, manifest included:
   ```sh
   gh release upload demos out/sets/demo-<set id>.* --repo OWNER/REPO
   ```
   Leave out `--clobber`: a set’s names are new, and `--clobber` deletes an existing
   asset before uploading, so a failed upload loses it (`gh release upload --help`).
3. **Check, then embed.** Only when the host serves every file of the set, by size and
   SHA-256, does the README change:
   ```sh
   vidtk check https://github.com/OWNER/REPO/releases/download/demos/ \
       --manifest out/sets/demo-<set id>.json --settings demo.yaml \
     && vidtk embed https://github.com/OWNER/REPO/releases/download/demos/ \
       --manifest out/sets/demo-<set id>.json --write --settings demo.yaml
   ```
   `embed --write` replaces the README’s demo block and writes the declaration,
   `docs/demos/demo.json`: the manifest plus `base_url`.
4. **Commit** the README and the declaration together, and open a pull request.
   In CI, `vidtk check` holds the README to the declaration offline, and
   `vidtk check --remote` reads the set back from its host; give both
   `--settings demo.yaml` when its `publish.*` settings are not the defaults.
5. **Prune, later.** To prune a mutable release, wait for the default branch to embed
   the new set. List the files no README names, then delete them.
   ```sh
   gh release view demos --repo OWNER/REPO --json assets --jq '.assets[].name' > assets.txt
   git show origin/main:README.md \
     | vidtk referenced - README.md --unreferenced assets.txt --settings demo.yaml
   gh release delete-asset demos NAME --repo OWNER/REPO --yes  # for each name listed
   ```
   Name every README that still shows a set in that one `referenced` call.
   Include open branches and published tags that still use it.
   Write other copies out first with `git show origin/BRANCH:README.md > BRANCH.md`.
   Each call lists what its own files do not name, so two calls would each list the set
   the other keeps. `referenced` counts a set in the listing only when the listing holds
   it whole: its manifest, WebP, still, and MP4 under one `<demo>-<set id>` name.
   Another file on the release is offered only if it has that exact shape, so read the
   list before deleting.

`vidtk prepare --base-url URL` prints the same loop for any other host, with the upload
and delete steps left to you.

### Immutable Releases

Prepare with a new tag for each set, for example `--tag demo-terminal-1`. Create the
draft with every file listed by `prepare`, including the manifest, then publish it.

```sh
gh release create demo-terminal-1 out/sets/demo-123456789abc.* \
  --repo OWNER/REPO --target "$(git rev-parse HEAD)" --draft --latest=false \
  --title 'Terminal demo' --notes 'Recorded with vidtk.'
gh release edit demo-terminal-1 --repo OWNER/REPO --draft=false --latest=false
```

Run the printed check and embed commands after publishing.
Earlier sets stay on their own releases.

### Attachments

GitHub names each file attached to an issue or pull request comment with an opaque URL,
`https://github.com/user-attachments/assets/<id>`, so a set there has no base URL. Give
each file its own URL instead:

1. **Prepare** with no host: `vidtk prepare demo.yaml`.
2. **Upload** the four media files as attachments, not the manifest: drag them into a
   comment, or run `gh issue comment N --attach FILE` with gh 2.99 or later.
   GitHub writes each file’s URL into the comment.
3. **Check, then embed**, naming each file’s URL by its role:
   ```sh
   vidtk check --manifest out/sets/demo-<set id>.json \
       --url webp=URL --url gif=URL --url still=URL --url video=URL \
     && vidtk embed --manifest out/sets/demo-<set id>.json \
       --url webp=URL --url gif=URL --url still=URL --url video=URL \
       --write --settings demo.yaml
   ```
   A file can also be named by its name, as `--url demo-<set id>.webp=URL`. The
   declaration records each file’s `url` and has no `base_url`. With no base URL, the
   manifest has no URL either, so `check` reads the four files alone.
4. **Commit** as above.
   `vidtk check --remote` reads each file from its declared URL, and `vidtk referenced`
   keeps a set whose declared URLs a README shows, so
   `vidtk referenced README.md --unreferenced out/sets` lists only older sets.

A member’s own URL can also stand beside a base URL: it overrides `<base_url><name>` for
that member alone.

## Requirements

- **gh**, for the commands above; `vidtk doctor` reports its version and whether it is
  signed in. No publishing command runs it; `doctor` runs only `gh --version` and
  `gh auth status`.
- **Sign-in.** `gh auth status` shows the account and the token’s scopes.
  Uploading and deleting assets needs write access to the repository.
- **gh 2.99 or later** only for `--attach`: cli/cli v2.99.0 (2026-09-01) added it to
  `gh issue comment`, and gh 2.98.0 has no such flag.
- **The read-back URL** is the release’s download URL, which `prepare` builds from
  `--repo` and `--tag`; vidtk never asks gh or the GitHub API for it.
  `check` reads it as a reader does, anonymously, following the redirect.

## Verified

Each fact, what showed it, and when:

- **A release asset URL answers 302**, typed `text/html` with
  `x-content-type-options: nosniff`, to `release-assets.githubusercontent.com`, which
  answers with `application/octet-stream` and `content-disposition: attachment`.
  `curl -sIL` on a published `.webp` asset, 2026-12-02.
- **An attachment URL answers 302 to storage that answers `image/png`.** `curl -sIL` on
  a `user-attachments/assets/` URL, 2026-12-02.
- **pypi-camo refuses `application/octet-stream` and passes `image/*`.**
  `tests/camo.test.ts` runs a port of its `proxy.go` against the local stand-in for both
  hosts, 2026-12-02.
- **GitHub keeps the embed whole on a repository page.** The Markdown API in `gfm` mode
  with a repository context returned the `<picture>`, both `<source>` elements, and the
  `<img>` unchanged, inside `<themed-picture>`, with the MP4 as a plain link,
  2026-12-02. In plain `markdown` mode, with no repository, it wrapped the `<img>` in a
  link inside the `<picture>`, and when the `<picture>` was itself inside a link, it
  moved the `<img>` out of the `<picture>` altogether.
- **Chrome shows the still under reduced motion and the animated WebP otherwise**, from
  octet-stream attachments behind a 302; both the WebP and the GIF animate.
  `tests/embed-browser.test.ts` in headless Chrome, sampling the screen, 2026-12-02.
- **WebKit decodes and animates the octet-stream WebP and GIF, and the `<picture>` shows
  the WebP.** The same test through `scripts/webkit-report.swift` on a Mac with reduced
  motion off, 2026-12-02. WebKit takes the setting from the system, so where the system
  asks for reduced motion, as GitHub’s macos-latest runner did, the test checks that the
  `<picture>` shows the still instead.
- **`gh release view --json` has an `isImmutable` field**, in `gh release view --help`
  of gh 2.98.0; cli/cli v2.76.0 (2025-07-17) added it to `release view`. 2026-12-02.
- **`gh issue comment --attach` arrived in gh 2.99.0.** The cli/cli release notes, and
  its absence from gh 2.98.0’s help, 2026-12-02.

## Not Yet Verified

- **Safari with an octet-stream WebP from github.com.** The WebKit test serves the
  stand-in from 127.0.0.1, not GitHub’s storage host.
  A browser picks a `<source>` by whether it supports the format, not by whether the
  file loads, so if Safari refused the WebP, the GIF would not take its place.
- **Attachments end to end**: uploading a set in the browser or with gh 2.99 or later
  (this machine has gh 2.98.0), and which of its files GitHub accepts as attachments,
  the WebP and the MP4 among them.
  The local stand-in answers as the attachment URL above did: a 302 to storage that
  serves the file with its own type.
- **npm’s rendering of the embed.** npm uses its own renderer, not GitHub’s.
- **Which tokens may upload release assets.** GitHub’s documentation covers it; no test
  here does.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
