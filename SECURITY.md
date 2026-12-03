# Security Policy

## Supported Versions

vidtk is in alpha. Security fixes go into the latest published version on npm only; to
get them, run `npx vidtk@latest` or raise the version you pin.

## Reporting a Vulnerability

Report a vulnerability privately through GitHub: on the repository’s **Security** tab,
choose **Report a vulnerability**. Please include the vidtk version, how to reproduce
the problem, and what an attacker could do with it.

If that button is missing, open an issue that asks for a private contact and contains no
details of the vulnerability.

You can expect an acknowledgment within a week.
A fix ships as a new patch version, and the advisory is published once that version is
on npm.

## Scope

vidtk runs the commands a scenario names, in a terminal it records, and serves its stage
page to a local headless Chrome.
A scenario is trusted input: running one is running its commands.
Reports about how vidtk handles untrusted input are in scope, such as a delivery set or
manifest read back from a host (`vidtk check`), a README it checks or edits, and the
environment it passes to scenario commands.

The supply-chain policy for vidtk’s own dependencies and releases is in
[SUPPLY-CHAIN-SECURITY.md](SUPPLY-CHAIN-SECURITY.md).

<!-- This document follows common-doc-guidelines.md.
See github.com/jlevy/practical-prose and review guidelines before editing.
-->
