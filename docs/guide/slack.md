# Slack

A demo shared in a Slack message: an MP4 that opens in Slack’s player, and a GIF that
animates in the channel itself.

## What to Make

```sh
vidtk make demo.yaml --channel slack
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The GIF animates in place** for members who allow animation, so a reader sees the
  demo without opening anything; it keeps the GIF’s default budget.
- **The MP4** is for full resolution.
- Slack’s documentation does not list animated WebP among the types it previews, so
  the profile uses a GIF.

## Host and Embed

Drag the files into a message, or upload them with Slack’s API and your own token
(`files.getUploadURLExternal`, then `files.completeUploadExternal`).
vidtk calls no host, so there is no command to print here.

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| File size | 1 GB | [Slack Help, add files to Slack](https://slack.com/help/articles/201330736-Add-files-to-Slack), 2026-12-02 | confirmed |
| Image previews | under 25,000 px on the longest side and 45 megapixels | same | confirmed |
| Animated images | each member can turn animation off | [Slack Help, animated images](https://slack.com/help/articles/228023907-Manage-animated-images-and-emoji), 2026-12-02 | confirmed; the default is not stated |
| GIF thumbnails | Slack makes an animated 360 px thumbnail | [Slack API, file object](https://docs.slack.dev/reference/objects/file-object/), 2026-12-02 | confirmed |
| MP4 and MOV | recognised types, with transcoded MP4 and HLS copies | same | confirmed; inline playback is not stated |
| WebM | plays inline | [Slack updates and changes, February 2017](https://slack.com/help/articles/115004846068-Slack-updates-and-changes), 2026-12-02 | confirmed (an old entry) |
| Animated WebP | not in Slack’s list of file types | same file object page | unverified |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02, within
  their budgets (`vidtk guide encoding`, Channels).

## Not Yet Verified

- Inline playback of an MP4 in a message, which Slack’s help pages do not state.
- Whether animated WebP animates in Slack.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
