# Changelog

## 0.1.0

First release of vidtk, extracted from fdu’s `cli-animate`.

- Terminal demos: `take` runs a scripted session for real under asciinema, `render`
  captures it frame by frame in headless Chrome into a lossless master, `verify` checks
  every frame against the recording, and `make` runs it all and delivers a web MP4 and
  a README GIF only when the check passes.
- Zero install: `npx vidtk@0.1.0` works from a read-only npm cache; the stage fonts are
  fetched into the user cache on first use.
- Chrome is driven over the DevTools Protocol directly, with no browser-automation
  dependency.
- Receipts record provenance (vidtk’s version, the scenario’s commit and dirty state,
  and SHA-256 digests) and no absolute path.
- Scenario commands see only an allowlisted environment, plus `env` and `pass_env`.
- `vidtk skill install` installs the agent skill for a project or a user.
- Every capture and encoding value is a setting, set by flag (`--set`), scenario, or
  default in that order; `vidtk settings` and `--dry-run` show each value and its
  source, and receipts record them.
  The [encoding guide](docs/guide/encoding.md) covers how to choose each one.
- Animated WebP delivery (`--webp`, `--profile webp`), and a still PNG (`--still`) for
  reduced motion and fallbacks.
- Size budgets: `--max-bytes` warns when a delivery is over and names what to lower.
- Terminal font family, line height, and colour theme are settable.
- Publishing a demo to a README, on any host: `vidtk prepare` copies the deliveries to
  a content-addressed set with a manifest and prints the commands that publish it;
  `vidtk check <base-url>` reads the set back, all or none, by size and SHA-256;
  `vidtk embed --write` writes the README’s `<picture>` embed and a declaration;
  `--url` gives a file its own URL, for a host such as GitHub’s attachments that names
  each upload itself;
  `vidtk check` holds the README to the declarations offline, for a repository’s lint;
  and `vidtk referenced --unreferenced` lists old sets to prune. vidtk runs no host’s
  commands. See [Publishing a Demo](README.md#publishing-a-demo).
- `vidtk guide` prints the guides shipped with the package: `github` covers publishing
  to a GitHub README with `gh`, and `encoding` every setting.
- `vidtk doctor` reports whether the optional `gh` is installed and signed in.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
