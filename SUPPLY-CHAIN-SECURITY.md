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
  `supply-chain-policy.json`. An exported `NPM_CONFIG_BEFORE` or other release-age
  variable overrides `.npmrc`; unset them before changing the lockfile, and let the
  check confirm the result.
- **First-party packages** (published by this project’s author, such as `tryscript`) are
  exempt from the age rule by name, not by version (`min-release-age-exclude` in
  `.npmrc` and `firstParty` in `supply-chain-policy.json`): the cool-off exists so
  somebody else notices a compromised upstream release first, which does not apply to
  our own. Integrity and registry signatures are still checked for them, and the age gate
  fails on an exemption that names no locked package.
  The maintainer’s approval of each exemption, with the publisher identity it trusts, is
  pending (vt-j129) and will be recorded here.
- **Lockfile.** CI installs with `npm ci`; commit `package-lock.json` with every
  manifest change and review its diff like code.
- **No lifecycle scripts.** `ignore-scripts=true` in `.npmrc` and in CI. vidtk itself
  has no install script, and needs none at run time; the Git hooks are installed by an
  explicit `npm run hooks-install`.
- **Audit.** `npm run check:advisories` (in CI) fails on any moderate or worse advisory
  in what users install.
  Against the whole tree, an advisory fails unless `acceptedAdvisories` in
  `supply-chain-policy.json` lists it with the bead tracking its fix and an expiry, and
  an entry fails once npm stops reporting it.
  Development-tool advisories are reported, not gated, until the fixes in vt-s8r0 clear
  the cool-off or the maintainer approves entries: `--dev-report-only` in `package.json`
  is that tracked relaxation, and removing it restores the gate.
- **Actions.** Every action is pinned to a full commit SHA with its version in a
  comment; `npm run check:workflows` refuses anything else, and Dependabot proposes
  updates weekly in one grouped pull request, each at least 14 days old.
- **Caches.** No workflow restores or saves an Actions cache (`cache-mode: none`), so no
  cached dependency can reach a check’s result or a release’s bytes.
- **Tools outside npm.** CI installs uv by exact version and SHA-256 (setup-uv) and runs
  flowmark-rs at an exact version through `uvx --exclude-newer '14 days'`, which applies
  the same cool-off. asciinema’s release binary is pinned by SHA-256
  (`scripts/install-tools.ts`).
- **Publishing.** Releases are published from the `v*` tag workflow through npm trusted
  publishing (OIDC): no npm token exists.
  See [publishing](docs/publishing.md).
- **No unpinned runners.** Never `npx` a tool without an exact version; run the
  repository’s own tools from `node_modules/.bin`.

## Changing a Dependency

1. Confirm the dependency is necessary, and inspect its source and ownership.
2. Choose a version public for at least 14 full days (`.npmrc` does this for you).
3. Regenerate only the lockfile, and review the manifest and lock diffs.
4. Run `npm run check:package-age`, `npm audit`, and the checks in the
   [development guide](docs/development.md).

## Exceptions

An exception to the cool-off (for example a security fix published days ago), or an
accepted advisory, needs a specific version or advisory, the reason, a tracking bead,
the maintainer’s approval in the pull request, and an expiry.
Agents do not approve exceptions or accept advisories.
An exception never waives integrity, signatures, or provenance.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
