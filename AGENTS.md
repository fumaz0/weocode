# weocode — working notes

Repository: https://github.com/fumaz0/weocode

## Commits

- After finishing any code, docs, or installer change, commit it and push to `main`.
- Use short conventional messages: `feat:`, `fix:`, `docs:`, `chore:`.
- Run `npm test` before committing code changes.
- Keep `dist/` up to date: the one-command installer ships the prebuilt files, so run `npm run build` and commit `dist/` with source changes.

## Features

- Doctor: `weocode doctor` / `/doctor` checks config, Node, Git, shell, endpoint, models, proxy, sessions, and instructions.
- Instructions: `AGENTS.md`, `WEOCODE.md`, `CLAUDE.md` from `~/.weocode` and the project tree (root to cwd, stopping at `.git`).
- Tokens: input/output usage is accumulated per session in the footer and saved in session JSON.
- Context compaction: `src/context.ts` summarizes older messages when the estimated context exceeds `WEOCODE_CONTEXT_LIMIT` (default 100k), and `/compact` forces it manually.
- Plan mode: `/plan` and `weocode run --plan` restrict tools to read-only; the Agent also rejects write/edit/bash if the model still calls them.
- Questions: the `question` tool opens a multiple-choice panel in the TUI and a numbered prompt in `weocode run`.
- Web search: `websearch` uses DuckDuckGo lite, with `WEOCODE_SEARCH_URL` for tests/forks.
- Mouse wheel scrolling: SGR mouse reports are parsed in `src/tui/mouse.ts`; the chat enables mouse tracking only on the chat screen.
- Pet: `src/tui/Pet.tsx` renders a moving terminal cat with moods for thinking/writing/tool/error/plan/question; `/pet` toggles it.
- Session pin/export/import: `toggleSessionPin`, `exportSession`, and `importSession` in `src/sessions.ts`; `p` pins from the settings session list.
- Sessions: search, multi-select, and delete from `ctrl+w` → Sessions.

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
