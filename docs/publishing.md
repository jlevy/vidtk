# Publishing

vidtk is published to npm as `vidtk` by `.github/workflows/release.yml` when a `v*` tag
on a commit of `main` is pushed.
The workflow is the state machine of `tbd guidelines release-engineering-rules`, and
every decision in it is a tested program, `scripts/release.ts`:

1. **Plan:** resolve the commit, version, and tag; the tag must equal `v` plus
   `package.json`’s version, on a commit of `main`.
2. **Gate:** run `npm run verify` on that commit.
3. **Package:** build and pack once; the built CLI must report the version; freeze the
   artifact manifest (`manifest.json`: file, size, SHA-256, npm integrity, commit, and
   run) and `SHA256SUMS`, and write the release notes from `CHANGELOG.md`.
4. **Validate:** on Linux and macOS, check that the tarball is the manifest’s bytes, run
   the end-to-end tests, check the packed file list and installed bin, and run the
   zero-install check against that tarball.
5. **Publish to npm** (environment `npm`, the only job with `id-token: write`): read the
   registry’s state for the version; publish only when it is absent, accept identical
   bytes as a previous attempt’s, and fail on different bytes.
   The dist-tag is always explicit (`distTag` in `scripts/release.ts`): `next` for a
   prerelease, `latest` for a version above the current `latest`, and
   `release-<major>.<minor>` for a patch to an older line, so `latest` never moves
   backwards. Then poll until the registry serves these bytes, install the version into
   an empty directory, and run it.
6. **GitHub Release** (the only job with `contents: write`): create it with the tarball,
   the manifest, and `SHA256SUMS` when absent, accept an identical one, and fail on a
   different one.

Both publishing jobs require a push to a protected `v*` tag and a plan that confirms its
commit is on `main`. A manual run always rehearses the release.
Every publication of vidtk queues behind the one running; none is cancelled.
npm trusted publishing (OIDC) authorizes the publish, and no npm token exists anywhere.

## One-Time Setup

Only the maintainer can take these steps (each is a bead):

1. **The npm bootstrap (vt-u6qx).** npm can register a trusted publisher only for a
   package that exists, so the first version is published by hand.
   It publishes the bytes a rehearsal froze, not a local build, so the tag’s run that
   follows finds them on npm, skips its own publish, and creates the GitHub Release:

   1. Rehearse the release commit (below), and download its `release` artifact.

   2. Signed in to npmjs.com with two-factor authentication, run its own copy of the
      release program, which checks the tarball against the manifest and the registry,
      and publishes without provenance (provenance needs a CI provider, and
      `publishConfig` asks for it):

      ```sh
      node release/tool/scripts/release.js bootstrap release
      ```

   3. On the package’s settings page, add a trusted publisher (GitHub Actions, owner
      `jlevy`, repository `vidtk`, workflow `release.yml`, environment `npm`), and in
      its publishing access settings require two-factor authentication and disallow
      tokens.

   The first version carries no provenance attestation; every later one does.

2. **The `npm` environment (vt-tx6t).** In the repository’s settings, create the
   environment `npm` and limit it to tags matching `v*`.

3. **Rulesets (vt-5ffz).** Protect `main` from force pushes and deletion.
   Restrict creation of `v*` tags to trusted release maintainers and protect those tags
   against updates and deletion.

After setup, push the tag on the rehearsed commit as in [Each Release](#each-release).
The tag’s run packs the commit again and checks that it produces the same bytes.
If a change in the runner’s Node or npm version changes those bytes, the publish job
stops and recovery requires a new version.

Renaming `release.yml` or the `npm` environment breaks publishing until the trusted
publisher is updated to match.

## Rehearse

Rehearse before the first release, after a change to the release tooling, and before a
new channel: Actions → Release → Run workflow, with a commit (40 hex digits) and its
`package.json` version.
A rehearsal runs plan, gate, package, and validate on that commit with no credentials,
and skips the two publishing jobs.

## Each Release

1. Assemble the changelog: `npm run changelog -- assemble <version>` moves the fragments
   in `changelog.d/` into `CHANGELOG.md`’s section for the version.
   Write the section’s introduction; the workflow refuses a version with no section.

2. Set `version` in `package.json` and `vidtk@<version>` in `skills/vidtk/SKILL.md` and
   `README.md` (a test requires the skill’s pin to equal the package version).

3. Merge to `main`, wait for CI on that commit to pass, and rehearse it.

4. Tag that exact commit and push the tag:

   ```sh
   git tag v<version> <sha> && git push origin v<version>
   ```

5. The workflow ends by checking the registry and an install itself.
   To look by hand: `npm view vidtk@<version> dist.attestations` and
   `npx --yes vidtk@<version> --version`.

## Release Checklist

- [ ] One commit on `main`, one version, and one tag identify the release.
- [ ] A rehearsal of that commit passed.
- [ ] `npm run verify` passed in the workflow’s gate job.
- [ ] Validation passed on Linux and macOS against the packed tarball.
- [ ] The npm and GitHub Release jobs report the version published, or identical.
- [ ] The workflow’s artifact (`release`) holds the manifest and checksums.

## Recovery

Keep the failed run, its `release` artifact, and its logs; they are the evidence.
A rerun reads the registry and the GitHub Release first, so it never repeats a finished
step.

- **Nothing published** (plan, gate, package, or validate failed): rerun a transient
  failure against the same tag.
  For a source fix, review the new commit, rehearse a new version, and tag that commit.
- **Published to npm, no GitHub Release:** rerun the failed jobs; npm reports identical
  and the GitHub Release is created.
- **The registry holds other bytes for the version** (the workflow says conflicting):
  stop. Never replace a published version; find out how those bytes got there, then
  release a new patch version.
- **A defective release:** deprecate it (`npm deprecate vidtk@<version> "<reason>"`),
  add a notice to its GitHub Release, keep its bytes and evidence, and publish a fixed
  patch version.
- **A compromised credential or workflow:** remove the trusted publisher on npmjs.com
  and the `npm` environment’s access, find the affected runs and versions from their
  manifests and npm’s provenance, deprecate those versions, and tell users in a security
  advisory ([SECURITY.md](../SECURITY.md)).
- **Validation fails on one platform:** the release is blocked.
  Dropping a platform is a separate, reviewed change to the supported matrix, never a
  way to turn a run green.

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
