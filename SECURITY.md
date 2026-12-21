# Security policy

## Supported versions

Security fixes go into the latest release. Please update to it before reporting.

| Version | Supported |
|---|---|
| Latest release | ✅ |
| Older releases | ❌ |

## Reporting a vulnerability

Please **don't open a public issue** for a security problem. Report it privately through GitHub:
[**Report a vulnerability**](https://github.com/Prestical/BreadPilot/security/advisories/new)
(the Security tab of the repository).

Please include:

- what an attacker could do, and what they need for it (for example another program on the same
  computer, a project file, a lesson file or a web page);
- the steps to reproduce it, and the version and operating system;
- a proof of concept if you have one.

You'll get an answer as soon as possible, usually within a week. Once the problem is confirmed, it is fixed in a new release, and
you are credited in the release notes unless you prefer not to be.

## What is in scope

- The desktop app and its local server. The server only answers on this computer (127.0.0.1) and
  needs a token that changes every time the app starts.
- Saved data: projects are encrypted with a key kept by the operating system, and the OpenAI key is
  stored encrypted and only sent to OpenAI. [Your data](README.md#your-data) in the README explains how.
- Files BreadPilot opens: project files, lesson courses and part packs. These are meant to be data
  only and must never run code.
- Sending programs to a board over USB.
- The build and release process, including the installers and their checksums.

## What is not a security problem

- **A circuit the safety checks let through but that could damage a board** is a serious bug, but
  not a secret one. Please open a normal [issue](https://github.com/Prestical/BreadPilot/issues) so
  others are warned too.
- Problems that need someone to already control your computer or your user account.
- Running the development servers (`npm run dev:api`, `npm run dev:web`) on a network address. They
  are made for your own computer only.
