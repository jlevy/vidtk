# Release Notes

A short clip of one change, in a release’s notes: a GitHub release body, a changelog
page, or a release post.
The limits below are GitHub’s, the commonest host for release notes; another host sets
its own.

## What to Make

```sh
vidtk make demo.yaml --channel release-notes
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The GIF shows inline**: every Markdown renderer animates one, so it reads the same
  on GitHub, in an RSS reader, and in an email of the notes.
- **The MP4** is attached or linked for full resolution.
- **The still** stands in when the GIF is over budget.
- **Keep each clip to one change.** A long walkthrough belongs in the docs, linked from
  the notes.

## Host and Embed

On GitHub, drag the GIF and the MP4 into the release’s description, which uploads them
as attachments, or upload them as release assets and link them.
`vidtk guide github` gives the `gh` commands; vidtk prints them and never runs them.
Embed the GIF with alt text, and link the MP4 under it:

```markdown
![What changed](https://example.com/demo.gif)

[Watch the change as an MP4 video](https://example.com/demo.mp4)
```

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Images and GIFs | 10 MB | [GitHub Docs, attaching files](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/attaching-files), 2026-12-02 | confirmed |
| Videos | 10 MB on a free plan, 100 MB on a paid one | same | confirmed |
| Video formats | `.mp4`, `.mov`, `.webm` | same | confirmed |
| Where attachments work | issues, pull requests, comments, discussions | same | confirmed; release descriptions are not named |
| Release assets | each under 2 GiB, up to 1000 per release | [GitHub Docs, about releases](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases), 2026-12-02 | confirmed |
| `gh` attachments | `gh issue comment --attach` takes PNG, JPEG, GIF, WebP, SVG, MP4, MOV, WebM | [GitHub changelog, 2026-09-01](https://github.blog/changelog/2026-09-01-github-cli-media-in-issues-pull-requests-and-comments/), 2026-12-02 | confirmed |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02, within
  their budgets (`vidtk guide encoding`, Channels).

## Not Yet Verified

- Whether an MP4 attached to a release description plays inline: GitHub’s docs do not
  say.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
