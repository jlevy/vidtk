# Supply-Chain Security

vidtk delays new third-party dependencies for at least 14 days, installs from its
committed lockfile, disables npm lifecycle scripts, pins GitHub Actions to reviewed
commits, and publishes to npm only through trusted publishing with provenance.
It follows the tbd `supply-chain-hardening` guideline and fdu’s policy, from which it
was extracted.

## Rules

- **Cool-off.** `.npmrc` sets `min-release-age=14`, so `npm install` resolves only
  versions published at least 14 days earlier.
  `npm run check:package-age` (in CI) checks every package in `package-lock.json`
  against the registry’s publication time, with the age and exemptions in
  `supply-chain-policy.json`.
  An exported `NPM_CONFIG_BEFORE` or other release-age variable overrides `.npmrc`;
  unset them before changing the lockfile, and let the check confirm the result.
- **First-party packages** (published by this project’s author, such as `tryscript`)
  are exempt from the age rule by name, not by version (`min-release-age-exclude` in
  `.npmrc` and `firstParty` in `supply-chain-policy.json`): the cool-off exists so somebody
  else notices a compromised upstream release first, which does not apply to our own.
  Integrity and registry signatures are still checked for them.
- **Lockfile.** CI installs with `npm ci`; commit `package-lock.json` with every
  manifest change and review its diff like code.
- **No lifecycle scripts.** `ignore-scripts=true` in `.npmrc` and in CI.
  vidtk itself has no install script, and needs none at run time.
- **Audit.** CI fails on a moderate or worse advisory in what users install
  (`npm audit --omit=dev`), checks registry signatures, and reports advisories in
  development tools.
- **Actions.** Every action is pinned to a full commit SHA with its version in a
  comment; `npm run check:workflows` refuses anything else, and Dependabot proposes
  updates weekly in one grouped pull request.
- **Publishing.** Releases are published from the `v*` tag workflow through npm trusted
  publishing (OIDC): no npm token exists. See [publishing](docs/publishing.md).
- **No unpinned runners.** Never `npx` a tool without an exact version; run the repository’s
  own tools from `node_modules/.bin`.

## Changing a Dependency

1. Confirm the dependency is necessary, and inspect its source and ownership.
2. Choose a version public for at least 14 full days (`.npmrc` does this for you).
3. Regenerate only the lockfile, and review the manifest and lock diffs.
4. Run `npm run check:package-age`, `npm audit`, and the checks in the
   [development guide](docs/development.md).

## Exceptions

An exception to the cool-off (for example a security fix published days ago) needs a
specific version, the reason, the maintainer’s approval in the pull request, and an
expiry. Agents do not approve exceptions.
An exception never waives integrity, signatures, or provenance.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
