# npm Package Page

The README on a package’s npmjs.com page.
npm renders it with GitHub’s Markdown API, so a README embed written for github.com
shows there too, but only its `<img>`: the GIF, or the still.
When the README is the same file as the repository’s, use the `github-readme` profile,
which makes these files and the WebP; this profile is for a README that only npm shows.

## What to Make

```sh
vidtk make demo.yaml --channel npm
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The GIF is what readers see**, so it has the README image budget.
  When it is over the budget, embed the still as the `<img>` and link the MP4.
- **The MP4 is a link**: npm does not play video in a README.

## Host and Embed

npm shows the README from the published package, not from the repository, so image URLs
must be absolute.
Host the files on a GitHub release or another HTTPS host; `vidtk guide github` gives the
`gh` commands for a release.
The `github-readme` embed works here unchanged: npm shows its `<img>`.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Renderer | GitHub Flavored Markdown through GitHub’s API | [npm Docs, about package README files](https://docs.npmjs.com/about-package-readme-files), 2026-12-02 | confirmed |
| README images | rewritten to camo URLs by GitHub’s API | GitHub’s Markdown API, called 2026-12-02; [anonymized URLs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-anonymized-urls) | confirmed for the API; unverified on an npm page |
| Image size | 5 MiB, camo’s default length limit | [atmos/camo `server.coffee`](https://github.com/atmos/camo/blob/master/server.coffee), 2026-12-02 | default confirmed; npm publishes no limit of its own |
| Image types | camo’s list includes GIF, PNG, JPEG, WebP, SVG; no video | [atmos/camo `mime-types.json`](https://github.com/atmos/camo/blob/master/mime-types.json), 2026-12-02 | confirmed as the documented list |
| `<video>` | GitHub’s API drops `autoplay`, `loop`, `playsinline`, and `poster` | GitHub’s Markdown API, called 2026-12-02 | confirmed for the API |
| `<picture>` on npm | the `<img>` is moved out of it, orphaning its sources | rendered on npmjs.com, 2026-12-01 (`vidtk guide github`) | confirmed |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02
  (`vidtk guide encoding`, Channels).
- What GitHub’s Markdown API keeps of `<picture>`, `<img>`, and `<video>`, by calling it
  on 2026-12-02.

## Not Yet Verified

- An npm package page itself: npmjs.com refuses automated reads, so the camo rewrite
  and size limit are known from GitHub’s API, not from npm.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
