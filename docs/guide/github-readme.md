# GitHub README

A looping demo at the top of a README, shown on github.com and, from the same README, on
npm and PyPI. The `github-readme` profile makes the files all three need;
`vidtk guide github` covers hosting them and the publishing loop as `gh` commands, and
this guide does not repeat it.

## What to Make

```sh
vidtk make demo.yaml --channel github-readme
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **Animated WebP is the image.** It was a third of the GIF’s size at the same rate on
  the terminal sample (`vidtk guide encoding`, Measurements).
- **The GIF is the `<img>` fallback**, which npm and PyPI show.
  When it is over its budget, the still is the fallback instead.
- **The still is the reduced-motion source**, and the frame that explains the demo on
  its own: choose it with `video.still.at`.
- **The MP4 is a link** under the image, for readers who want full resolution.
- **Width.** The README column is 838 CSS pixels on a desktop; a 1× delivery near 1200
  px stays sharp there and on phones.
  Set `video.webp.width` and `video.gif.width` when a take’s 1× width is far from that.
- **Length.** A loop of 6–20 s stays within the image budget at the profile’s rate.
  `make` warns past the profile’s length limit: link the MP4 for a longer walkthrough.

## Host and Embed

Host the files on a published GitHub release, or as issue attachments when the README is
also a PyPI page (only attachments are served with the `image/*` type PyPI’s proxy
requires). `vidtk guide github` gives the `gh` commands and the `<picture>` embed; vidtk
prints them and never runs them.

The embed, in short:

- a `<picture>` whose first `<source>` is the still for
  `prefers-reduced-motion: reduce`, then the WebP, then an `<img>` of the GIF (or the
  still) with a width and alt text;
- absolute URLs, since npm and PyPI render the README away from the repository;
- no `<a>` around the `<picture>`, and no `height`, `srcset` descriptors, `sizes`,
  `loading`, or `style`, which GitHub strips or rewrites.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Proxied README image limit | 5 MiB (camo’s default length limit) | [atmos/camo `server.coffee`](https://github.com/atmos/camo/blob/master/server.coffee), 2026-12-02 | confirmed as camo’s default; GitHub’s production value is unpublished |
| README column width | 838 CSS px on a desktop, 294–364 on phones | measured on github.com, 2026-12-01 (`vidtk guide github`) | confirmed |
| `<picture>` in a README | supported | [GitHub Docs, basic formatting syntax](https://docs.github.com/en/get-started/writing-on-github/getting-started-with-writing-and-formatting-on-github/basic-writing-and-formatting-syntax), 2026-12-02 | confirmed |
| Video in a README | GitHub plays no externally hosted video and does not proxy video | [GitHub Docs, anonymized URLs](https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/about-anonymized-urls), 2026-12-02 | confirmed |
| npm and PyPI | show the `<img>` fallback | `vidtk guide npm` and `vidtk guide pypi` | see those guides |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02, each within
  its budget (`vidtk guide encoding`, Channels).
- The embed rules above come from renders on github.com recorded on 2026-12-01, which
  `vidtk guide github` describes.

## Not Yet Verified

- GitHub’s production camo limit: 5 MiB is the open-source default.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
