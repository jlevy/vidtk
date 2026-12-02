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

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
