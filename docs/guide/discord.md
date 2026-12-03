# Discord

A demo attached to a Discord message, within a free account’s upload limit.
Animated WebP animates in Discord, and is much smaller than a GIF.

## What to Make

```sh
vidtk make demo.yaml --channel discord
```

The profile’s values, each of which a flag or the scenario overrides:

{{values}}

- **The WebP animates in the message**: Discord plays animated WebP in attachments and
  embeds on every platform.
- **The MP4** is for full resolution.
- Both stay within a free account’s upload limit, so anyone can post them; with Nitro or
  a boosted server, raise the budgets.

## Host and Embed

Drag the files into a message, or post them with a webhook or bot and your own token.
vidtk calls no host, so there is no command to print here.

## Platform Limits

Discord’s help center refuses automated reads, so its rows come from search-engine
excerpts of its own pages.

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Upload, free account | 20 MB since August 2026 (was 10 MB) | [Discord, File Attachments FAQ](https://support.discord.com/hc/en-us/articles/25444343291031-File-Attachments-FAQ), 2026-12-02 | from excerpts; one cached copy still says 10 MB |
| Upload, Nitro Basic and Nitro | 50 MB, and up to 1 GB | same | unverified: third-party pages give 500 MB for Nitro |
| Size checked before compression on mobile | yes, since the August 2026 change | same | from an excerpt |
| Animated WebP | animates in attachments and embeds on every platform | [Discord blog, modern image formats](https://discord.com/blog/modern-image-formats-at-discord-supporting-webp-and-avif), 2026-12-02 | confirmed |
| Inline video | MP4 and MOV are supported types | Discord File Attachments FAQ, 2026-12-02 | from an excerpt; inline playback unverified |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02, within
  their budgets (`vidtk guide encoding`, Channels).

## Not Yet Verified

- The 20 MB limit, which Discord’s page states but vidtk could not read directly.
- Inline playback of an MP4 in a message.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
