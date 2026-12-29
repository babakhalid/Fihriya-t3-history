# Security

Please report a vulnerability in private, through [GitHub's security advisories](https://github.com/babakhalid/recursive_research/security/advisories/new). Do not open a public issue.

## What to know

- Fihriya runs on your Mac with your account. Agents and approved experiments can read your files and run commands. It is not a sandbox.
- An experiment runs only after you approve its place, time limit and number of runs. The agents may change its code between the runs you allow.
- Keys that you enter are stored on your Mac. Sign-ins to Claude, Codex and others stay with those programs.
- The local server listens on your own computer and asks each client to pair first. See [authentication](./docs/internals/04_environment-auth.md).
