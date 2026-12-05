# weocode — working notes

Repository: https://github.com/fumaz0/weocode

## Commits

- After finishing any code, docs, or installer change, commit it and push to `main`.
- Use short conventional messages: `feat:`, `fix:`, `docs:`, `chore:`.
- Run `npm test` before committing code changes.
- Keep `dist/` up to date: the one-command installer ships the prebuilt files, so run `npm run build` and commit `dist/` with source changes.

## Install

- `install.sh` — macOS, Linux, Git Bash
- `install.ps1` — Windows PowerShell
- Both clone the repository, run `npm pack`, and install the tarball globally.
