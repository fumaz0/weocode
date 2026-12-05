# weocode — working notes

Repository: https://github.com/fumaz0/weocode

## Commits

- After finishing any code, docs, or installer change, commit it and push to `main`.
- Use short conventional messages: `feat:`, `fix:`, `docs:`, `chore:`.
- Run `npm test` before committing code changes.
- Keep `dist/` up to date: the one-command installer ships the prebuilt files, so run `npm run build` and commit `dist/` with source changes.

## Releases

- Bump the version in `package.json` (and `package-lock.json`). `src/version.ts` reads it at runtime.
- The update check compares that version with `package.json` on `main`.
- The check tries raw.githubusercontent.com, jsDelivr, and the GitHub contents API; if all fail, `/update` and `weocode update` still install the latest release directly.
- `/update` and `weocode update` run `npm pack github:fumaz0/weocode#main` and install the tarball globally.
- `WEOCODE_UPDATE_URL` overrides the version manifest (used by tests).

## Install

- `install.sh` — macOS, Linux, Git Bash
- `install.ps1` — Windows PowerShell
- Both clone the repository, run `npm pack`, and install the tarball globally.
