# PyPI Project Page

PyPI keeps a README’s `<picture>` element but strips `<source>` and `<video>`. Its image
proxy loads the fallback `<img>` only if the host serves it with an `image/*` content
type. If the same README appears on GitHub, use the `github-readme` profile and host the
images as attachments.

## What to Make

```sh
vidtk make demo.yaml --channel pypi
```

Override these settings in the scenario or on the command line.

{{values}}

- **The GIF is what readers see.** When it is over the budget, embed the still as the
  `<img>`.
- **The MP4 is a link**: PyPI’s page allows no video.

## Host and Embed

GitHub issue attachments serve the required image type.
GitHub release assets use `application/octet-stream`, which PyPI’s proxy refuses.
`vidtk guide github` gives the `gh` commands for attachments.
A static site or bucket that sets `Content-Type: image/gif` works too: check with
`curl -sI <url>` that the type is `image/*` before publishing.

Embed with absolute URLs and only the attributes PyPI keeps on `<img>`: `src`, `width`,
`height`, `alt`, `align`, and `class`.

```html
<img src="https://example.com/demo.gif" width="800" alt="What the demo shows">

[Watch the demo as an MP4 video](https://example.com/demo.mp4)
```

## Platform Limits

| Fact | Value | Source, checked | Status |
| --- | --- | --- | --- |
| Allowed tags | include `img` and `picture`; not `source` or `video` | [readme_renderer `clean.py`](https://github.com/pypa/readme_renderer/blob/main/readme_renderer/clean.py), 2026-12-02 | confirmed |
| `<img>` attributes | `src`, `width`, `height`, `alt`, `align`, `class`; no `srcset` | same | confirmed |
| readme_renderer on PyPI | 46.0 | [warehouse `requirements/main.txt`](https://github.com/pypi/warehouse/blob/main/requirements/main.txt), 2026-12-02 | confirmed |
| Proxy content type | `image/*` only; video needs a flag PyPI does not pass | [pypi/camo `proxy.go`](https://github.com/pypi/camo/blob/main/pkg/camo/proxy.go) and [`Procfile`](https://github.com/pypi/camo/blob/main/Procfile), 2026-12-02 | confirmed |
| Proxy size limit | set from the deployment’s environment; the number is not public | [pypi/camo `Procfile`](https://github.com/pypi/camo/blob/main/Procfile), 2026-12-02 | a limit exists; its value is unverified |
| Media on the page | the page’s CSP has no `media-src` | [warehouse `csp.py`](https://github.com/pypi/warehouse/blob/main/warehouse/csp.py), 2026-12-02 | confirmed |

## Verified

- The profile’s deliveries were made from the terminal sample on 2026-12-02
  (`vidtk guide encoding`, Channels).
- The tag and attribute allow-list, and the proxy’s content-type rule, from their source
  code on 2026-12-02.

## Not Yet Verified

- PyPI’s proxy size limit; the profile keeps the 5 MiB README budget until it is known.
- That a disallowed `<picture>` child is dropped while its `<img>` stays, which follows
  from the sanitizer’s documented defaults.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
