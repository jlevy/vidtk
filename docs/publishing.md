# Publishing

The [Release workflow](../.github/workflows/release.yml) publishes `vidtk` to npm when a
protected `v*` tag is pushed at a commit on `main`.
[The release program](../scripts/release.ts) implements the checks at each stage.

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

The repository and npm package maintainers do this before the first release (vt-5ffz,
vt-tx6t, and vt-u6qx).

1. In GitHub **Settings → Rulesets**, protect `main` against force pushes and deletion.
   Create one active tag ruleset for `v*` that restricts creation to release maintainers
   and another that blocks updates and deletion without a bypass.
   The division lets a maintainer create a release tag without permission to move it.
   [GitHub rulesets](https://docs.github.com/en/repositories/configuring-branches-and-merges-in-your-repository/managing-rulesets/creating-rulesets-for-a-repository)
2. In **Settings → Environments**, create `npm` with only the `v*` tag pattern.
   Configure a required release reviewer who can compare the tag run’s artifact to the
   rehearsal before approving the publish job.
   [GitHub deployment environments](https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/managing-environments-for-deployment)
3. Enable immutable releases in GitHub.
   The workflow’s `gh release create` uploads the assets to a draft before publishing
   it. Once published, GitHub protects the tag and the assets.
   [GitHub CLI release creation](https://cli.github.com/manual/gh_release_create)

## First npm Alpha

1. Prepare an explicit prerelease, for example `0.1.0-alpha.1`, using
   [Each Release](#each-release).
   Carry the existing first-release notes and pending changelog fragments into the alpha
   section. A version of `0.1.0` goes to `latest`, while `0.1.0-alpha.1` goes to `next`.
   Wait for the final commit’s CI, including the native macOS recording.
   Rehearse that commit and retain the validated tarball and manifest.
2. If the npm name still returns 404, reserve it from the maintainer’s npm session using
   `npm stage publish` with npm 11.15.0 or newer and Node 22.14.0 or newer.
   Stage a minimal public package named `vidtk` at a separate version such as
   `0.0.0-bootstrap.0` with `--tag bootstrap --provenance=false`. Keep it unapproved.
   npm creates a public `0.0.0-stage` placeholder.
   The staged tarball stays private and its version stays reserved until it is approved
   or rejected. [npm staged publishing](https://docs.npmjs.com/staged-publishing/)
3. On the package settings page, add a GitHub Actions trusted publisher with owner
   `jlevy`, repository `vidtk`, workflow filename `release.yml`, and environment `npm`.
   Explicitly allow direct `npm publish`, which the workflow calls.
   Set **Publishing access** to require two-factor authentication and disallow tokens.
   Create the connection when the release is ready to tag.
   Its first successful trusted publish must complete within two days.
   A rehearsal and a run that finds identical bytes already on npm both skip that
   publish. [npm trusted publishing](https://docs.npmjs.com/trusted-publishers/)
4. Push the protected tag on the rehearsed commit.
   The tag run builds its own tarball.
   At the `npm` environment review, compare its package version, commit, tarball
   SHA-256, SRI, and size to the rehearsal.
   The manifest’s run URL differs between runs.
   If the bytes differ, withhold approval and investigate the toolchain and the build
   inputs before publishing.
5. After the run succeeds, verify that npm’s `next` points to the alpha, its provenance
   identifies the release commit and workflow, and the registry serves the same
   integrity as the release manifest.
   Check the downloaded GitHub assets against the rehearsed tarball, then install the
   exact npm version from an empty directory.
   Reject the unused bootstrap stage with maintainer 2FA. FDU and Metabrowser can adopt
   the npm version in separate changes after their demo checks pass.

The release workflow uses the npm bundled with Node 24, which can change between runs.
Record the exact Node and npm versions from the package job.
Pinning the packer and checking the approved digest in the workflow would let it enforce
the artifact comparison itself.

The release tool also has a manual `bootstrap` command for a maintainer who chooses to
publish the first version from the rehearsal artifact with 2FA. Run
`node release/tool/scripts/release.js bootstrap release` on the downloaded artifact.
That publication has no provenance.
When the protected tag runs, it recognizes the registry bytes, checks the install, and
creates the GitHub Release.
If using this path, time the trusted publisher setup for the next version that the
workflow will actually publish.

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

2. Run `npm version <version> --no-git-tag-version --ignore-scripts` to update
   `package.json` and `package-lock.json`. Update the `vidtk@<version>` pins in
   `skills/vidtk/SKILL.md` and `README.md`. A test requires the skill’s pin to equal the
   package version.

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
- [ ] The tag run and rehearsal identify the same commit and tarball bytes.
- [ ] The npm version has the expected dist-tag and integrity, and publishes provenance
  when the workflow performs the publish.
  A fresh install runs the exact version.
- [ ] The GitHub Release’s downloaded tarball matches the manifest and checksums.
- [ ] The workflow’s artifact (`release`) holds the manifest and checksums.

## Recovery

Keep the failed run, its `release` artifact, and its logs; they are the evidence.
A rerun reads the registry and looks for the GitHub Release before creating them.
The GitHub step compares the checksum file of an existing release.
Download the other assets to check their presence and bytes, especially after an
interrupted asset upload.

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
