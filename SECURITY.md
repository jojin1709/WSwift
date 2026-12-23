# Security Policy

WSwift is open source (AGPL-3.0). We take security reports seriously.

## Supported versions

The latest release (currently **0.3.x**) receives security fixes. Older
releases are not supported.

## Reporting a vulnerability

**Please do not open a public issue for a security problem.**

- Preferred: use GitHub private vulnerability reporting — go to the
  **Security** tab of https://github.com/jojin1709/WSwift and click
  **Report a vulnerability**.
- Or email **jojinn1709@gmail.com** with the details.

Please include: WSwift version, Windows version, steps to reproduce,
impact, and any logs (remove tokens, Apple ID data, and personal paths).
We aim to acknowledge within 72 hours and to keep you updated until a fix
is released. Credit is given in the release notes unless you prefer
anonymity.

## What WSwift stores (and does not)

- The GitHub token is stored **only** in Windows Credential Manager.
- WSwift never asks for or stores Apple ID passwords or 2FA codes.
- Run logs are redacted before being written to the local database.
- There is no telemetry.

## Scope

In scope: the WSwift desktop app, the NSIS installer, the workflows in
this repository, and the website. The security design and its accepted
risks are documented in [`docs/SECURITY_REVIEW.md`](docs/SECURITY_REVIEW.md).
