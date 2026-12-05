# weocode

A minimal, monochrome coding agent for the terminal. Bring your own model.

`weocode` connects to an LLM and gives it real tools: read and write files, edit code, search a repository, run shell commands, and fetch documentation. Everything runs on your machine, in your working directory. File writes run directly; read-only shell commands are auto-approved; other commands ask first.

```
 █   █ █████ █████ █████ █████ ████  █████
 █   █ █     █   █ █     █   █ █   █ █
 █ █ █ ████  █   █ █     █   █ █   █ ████
 ██ ██ █     █   █ █     █   █ █   █ █
 █   █ █████ █████ █████ █████ ████  █████
```

## Features

- **First-run setup** — choose a provider, paste an API key, pick a model.
- **Live model lists** — weocode asks the provider for its current models and falls back to built-in suggestions if the endpoint has none.
- **Settings menu** — press `ctrl+w` to switch models, connect any provider, or manage sessions without typing commands.
- **Providers** — the settings menu lists every provider with its status and lets you connect or reconfigure one in place.
- **Sessions** — every conversation is saved to `~/.weocode/sessions`; search, pin, multi-select, export/import, and delete old sessions from the settings menu.
- **Pet** — a tiny terminal cat walks across the chat and changes expression with the agent state. Toggle with `/pet`.
- **Project instructions** — reads `AGENTS.md`, `WEOCODE.md`, and `CLAUDE.md` from the global config directory and the project tree.
- **Token counter** — shows input and output tokens for the current session in the footer.
- **Context compaction** — when the context grows too large, older steps are replaced with a compact summary instead of being dropped blindly. Use `/compact` to do it manually.
- **Plan mode** — `/plan` or `weocode run --plan` keeps the agent read-only while it inspects the workspace and proposes a plan.
- **Questions** — the agent can ask multiple-choice questions and wait for your answer before continuing.
- **Web search** — the `websearch` tool finds current documentation and errors without leaving the terminal.
- **Doctor** — `/doctor` or `weocode doctor` checks config, Node, Git, shell, endpoint, models, proxy, sessions, and instructions.
- **Self-update** — weocode checks GitHub for a newer version and installs it with `/update` or `weocode update`.
- **Full-screen interface** — a centered launch screen, a scrollable transcript, and a fixed input bar, all in the terminal's alternate screen.
- **Streaming responses** with a clean black-and-white TUI.
- **Real tools** — files, shell, search, and web fetch.
- **Permissions** — file writes run without prompting; read-only shell commands such as `dir`, `ls`, `pwd`, `cat`, and `git status` are auto-approved; everything else asks once, always for the session, or deny.
- **Any provider** — OpenAI, Anthropic, DeepSeek, Gemini, OpenRouter, Groq, Mistral, xAI, Ollama, or any OpenAI-compatible endpoint.
- **One-shot mode** for scripts and pipelines.
- **No telemetry.** Your key lives in `~/.weocode/config.json` and is sent only to the provider you choose.

## Install

Requires Node.js 22 or newer.

One command:

```bash
# macOS, Linux, Git Bash
curl -fsSL https://raw.githubusercontent.com/fumaz0/weocode/main/install.sh | bash
```

```powershell
# Windows PowerShell
irm https://raw.githubusercontent.com/fumaz0/weocode/main/install.ps1 | iex
```

The installer installs the prebuilt package from the GitHub repository. Set `WEOCODE_REPO=owner/repo` to install from a fork or another branch with `WEOCODE_REF`. Set `WEOCODE_NPM_PACKAGE` to install an npm tarball instead.

From source:

```bash
git clone https://github.com/fumaz0/weocode.git
cd weocode
npm install
npm run build
npm link
```

`npm link` puts `weocode` on your `PATH`. You can also run it directly with `node dist/cli.js`.

## Quick start

```bash
weocode
```

On first launch, weocode asks for:

1. **Provider** — DeepSeek, OpenAI, Anthropic, Google Gemini, OpenRouter, Groq, Mistral, xAI, Ollama, or a custom OpenAI-compatible endpoint.
2. **API key** — masked while typing. Ollama and custom endpoints do not require one.
3. **Model** — weocode fetches the current list from the provider's `/models` endpoint. Type to filter it, pick a model, or enter any model name.

Then describe a task:

```
❯ add input validation to the signup handler and run the tests
```

## Commands

| Command | Description |
| --- | --- |
| `weocode` | Start the interactive terminal UI. |
| `weocode run "task"` | Run a single task and print the result. |
| `weocode run "task" --plan` | Run in read-only plan mode. |
| `weocode setup` | Re-run provider and model setup. |
| `weocode models` | List models from the active endpoint. |
| `weocode doctor` | Check config, tools, network, and instructions. |
| `weocode export [--session id] [--output file]` | Export a session to JSON. |
| `weocode import <file>` | Import a session JSON file. |
| `weocode update [--check]` | Check for and install a newer version. |
| `weocode config` | Show the active configuration (key masked). |
| `weocode --help` | Show help. |
| `weocode --version` | Show the version. |

Inside the chat:

| Command | Description |
| --- | --- |
| `/help` | Show commands and keyboard shortcuts. |
| `/new` | Start a new session. |
| `/sessions` | Open the saved sessions list. |
| `/settings` | Open the settings menu. |
| `/plan` | Toggle read-only plan mode. |
| `/pet` | Toggle the little terminal cat. |
| `/compact` | Summarize older messages to free context. |
| `/export [file]` | Export the current session. |
| `/import <file>` | Import a session file and open it. |
| `/doctor` | Run diagnostics and show what needs fixing. |
| `/update` | Check for and install a newer weocode. |
| `/clear` | Clear the conversation and start fresh. |
| `/model` | List models from the provider endpoint. |
| `/model <name>` | Switch the active model. |
| `/setup` | Change provider, endpoint, or API key. |
| `/exit` | Quit. |

Keyboard: `enter` sends, `shift+enter` or `ctrl+j` inserts a newline, `esc` stops the current task, `ctrl+w` opens settings, the mouse wheel / `page up` / `page down` scrolls the transcript, `up`/`down` walks prompt history, `ctrl+c` aborts or quits. The UI uses the terminal's alternate screen, so your shell scrollback is restored when you exit.

## Settings and sessions

Press `ctrl+w` anywhere in the chat to open the settings menu:

- **Model** — loads the live model list from the active endpoint. Type to filter, use the arrow keys, and press enter to switch.
- **Providers** — shows every provider with its connection status. Press enter on one to connect or reconfigure it; its key and model are saved and it becomes active.
- **Sessions** — search, pin with `p`, multi-select with `space`, open, or delete saved conversations. `d` deletes the selection (or the highlighted session) after a second `d`. Session rows show age, message count, model, token usage, and a `★` for pinned sessions.
- **New session** — start a fresh conversation without leaving the menu.

Sessions are stored as individual JSON files under `~/.weocode/sessions`. Each one keeps the full agent history, the transcript, the model, the working directory, token usage, and the pin flag. On startup weocode resumes the most recent session for the current directory; pinned sessions sort first. `/new` or the menu's **New session** starts a fresh one. Use `/sessions` to jump straight to the list. The footer shows input/output tokens for the current session. Export with `/export [file]` or `weocode export`, and import with `/import <file>` or `weocode import <file>`.

## Plan mode, questions, and compaction

- `/plan` toggles read-only plan mode. In plan mode the agent can use `read`, `list`, `glob`, `grep`, `fetch`, `websearch`, and `question`; `write`, `edit`, and `bash` are unavailable. Leave plan mode with `/plan` to let it implement. `weocode run "task" --plan` does the same for one-shot runs.
- The `question` tool lets the agent ask a multiple-choice question. The TUI shows the choices with arrow keys and enter; `weocode run` prints a numbered prompt. In non-interactive runs the tool tells the model to choose a reasonable default.
- When the estimated context exceeds `WEOCODE_CONTEXT_LIMIT` (default 100k tokens), older messages are replaced with a compact summary of the work so far. `/compact` does the same on demand. The transcript keeps showing the full history.

## Updates

weocode checks the `fumaz0/weocode` repository for a newer version when the chat starts. If one is available, the launch screen and the footer show it:

```
↑ v0.1.2 available · /update
```

Run `/update` to install it, or use the CLI:

```bash
weocode update           # install the latest version
weocode update --check   # only check, do not install
weocode update --force   # reinstall even when already current
```

The updater packs the latest release from GitHub and installs it with `npm install -g`; restart weocode after it finishes. If the version check is unavailable, `/update` and `weocode update` still try to install the latest release directly. Set `WEOCODE_REPO` and `WEOCODE_REF` to update from a fork or another branch.

### Upgrading from 0.1.0

`0.1.0` predates `/update` and `weocode update`, so it cannot update itself. Re-run the installer once:

```powershell
irm https://raw.githubusercontent.com/fumaz0/weocode/main/install.ps1 | iex
```

```bash
curl -fsSL https://raw.githubusercontent.com/fumaz0/weocode/main/install.sh | bash
```

The installer replaces the global package and keeps your config and sessions in `~/.weocode`. After that, check `weocode --version` and use `/update` or `weocode update` for future releases.

## Providers

| Provider | Default endpoint | Built-in fallback models |
| --- | --- | --- |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat`, `deepseek-reasoner` |
| OpenAI | `https://api.openai.com/v1` | `gpt-5.1`, `gpt-5`, `gpt-4.1`, `o4-mini` |
| Anthropic | `https://api.anthropic.com` | `claude-sonnet-4-5`, `claude-opus-4-1` |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-pro`, `gemini-2.5-flash` |
| OpenRouter | `https://openrouter.ai/api/v1` | `anthropic/claude-sonnet-4.5` |
| Groq | `https://api.groq.com/openai/v1` | `llama-3.3-70b-versatile` |
| Mistral | `https://api.mistral.ai/v1` | `mistral-large-latest`, `codestral-latest` |
| xAI | `https://api.x.ai/v1` | `grok-4`, `grok-3` |
| Ollama | `http://localhost:11434/v1` | `qwen3-coder`, `llama3.1` |
| Custom | your URL | any OpenAI-compatible model |

The table lists built-in fallback suggestions. During setup and when you run `weocode models` or `/model`, weocode asks the provider for the real list:

- OpenAI-compatible providers: `GET <base-url>/models`
- Anthropic: `GET <base-url>/v1/models`
- Google Gemini: `GET https://generativelanguage.googleapis.com/v1beta/openai/models`

If the endpoint is unreachable or does not expose a model list, the built-in suggestions remain available and you can always type a model name manually. Every provider accepts a custom model name; the model must support tool calling.

### Custom endpoints

Choose **Custom endpoint** during setup and enter the full OpenAI-compatible base URL, for example:

- LM Studio: `http://localhost:1234/v1`
- vLLM: `http://localhost:8000/v1`
- A proxy or gateway: `https://your-gateway.example.com/v1`

weocode appends `/chat/completions` to the base URL. For Anthropic, it appends `/v1/messages` unless the URL already ends with `/v1` or `/messages`.

## Project instructions

weocode reads instruction files from the global config directory and from every directory between the repository root and the working directory:

- `~/.weocode/AGENTS.md`
- `AGENTS.md`
- `WEOCODE.md`
- `CLAUDE.md`

Closer files win when instructions conflict. The content is added to the system prompt on every turn, so editing `AGENTS.md` during a session takes effect on the next message. `/doctor` shows which instruction files are loaded.

## Tools

| Tool | What it does | Permission |
| --- | --- | --- |
| `read` | Read a text file with line ranges. | No |
| `write` | Create or overwrite a file. | No |
| `edit` | Replace an exact string in a file. | No |
| `list` | List a directory. | No |
| `glob` | Find files by pattern. | No |
| `grep` | Search file contents (uses ripgrep if installed). | No |
| `bash` | Run a shell command. | Read-only commands no; others yes |
| `fetch` | Fetch a URL as text. | No |
| `websearch` | Search the web for current docs and errors. | No |
| `question` | Ask the user a multiple-choice question. | No |

Read-only shell commands run without a prompt: `dir`, `ls`, `pwd`, `cd`, `echo`, `type`, `cat`, `head`, `tail`, `wc`, `grep`, `rg`, `findstr`, `where`, `which`, `whoami`, `hostname`, `date`, `ver`, `tree`, and version probes (`git --version`, `node --version`, `npm --version`). Safe git queries such as `git status`, `git diff`, `git log`, `git show`, `git remote -v`, and `git branch` (listing only) are included. Redirects, pipes, command chaining, and everything that can write or delete still ask first.

Permissions for unsafe commands are remembered per tool for the current session. **Allow always** for `bash` permits all later bash commands until you restart weocode.

Commands run non-interactively: stdin is not connected, so interactive programs will wait until the timeout. Pass non-interactive flags (for example `npm test -- --run` or `git --no-pager`) when a tool might prompt.

## Configuration

Config is stored at `~/.weocode/config.json` (mode `0600` on POSIX) and looks like this:

```json
{
  "version": 1,
  "provider": "deepseek",
  "providers": {
    "deepseek": {
      "apiKey": "sk-...",
      "baseURL": "https://api.deepseek.com/v1",
      "model": "deepseek-chat"
    }
  },
  "createdAt": "2026-01-01T00:00:00.000Z",
  "updatedAt": "2026-01-01T00:00:00.000Z"
}
```

Environment overrides:

| Variable | Purpose |
| --- | --- |
| `WEOCODE_API_KEY` | Override the stored API key. |
| `WEOCODE_PROVIDER` | Override the provider id. |
| `WEOCODE_MODEL` | Override the model. |
| `WEOCODE_BASE_URL` | Override the endpoint. |
| `WEOCODE_HOME` | Use a different config directory. |
| `WEOCODE_SHELL` | Shell used by the `bash` tool. |
| `WEOCODE_CONNECT_TIMEOUT` | Connection timeout in milliseconds (default `30000`). |
| `WEOCODE_CONTEXT_LIMIT` | Estimated token limit before context compaction (default `100000`). |
| `WEOCODE_SEARCH_URL` | Override the web search endpoint (tests and forks). |
| `WEOCODE_REPO` | GitHub repository used by updates. |
| `WEOCODE_REF` | Branch or tag used by updates. |
| `WEOCODE_UPDATE_URL` | Override the update version manifest (tests/forks). |
| `WEOCODE_DISABLE_UPDATE_CHECK` | Set to `1` to skip the automatic update check on launch. |

Network requests honour the standard `HTTP_PROXY`, `HTTPS_PROXY`, and `NO_PROXY` environment variables, including during model discovery. When Node supports it, weocode also trusts the operating system's certificate store, so HTTPS inspection by a proxy or antivirus does not break provider requests. On older Node versions, set `NODE_EXTRA_CA_CERTS` to the proxy's root certificate instead.

Environment-only configuration works too:

```bash
WEOCODE_PROVIDER=custom \
WEOCODE_BASE_URL=http://localhost:8000/v1 \
WEOCODE_MODEL=qwen3-coder \
WEOCODE_API_KEY=local \
weocode run "list the files in this project" -y
```

## One-shot mode

```bash
weocode run "fix the TypeScript error in src/index.ts"
```

Tool activity and permission prompts go to `stderr`; assistant text goes to `stdout`, so the result can be piped:

```bash
weocode run "summarize the API in docs/" -y
```

If stdin is not a TTY (CI, pipes), unsafe commands are denied unless you pass `--yes`.

`--yes` / `-y` auto-approves every tool call — use it only in trusted workspaces.

## Security

- API keys are stored in plaintext in your config file (`0600` on POSIX). Treat that file like a secret.
- The agent can run shell commands and modify files. File writes and read-only shell commands run without prompts; destructive commands still ask. Review the transcript and only run weocode in workspaces you trust.
- `--yes` disables permission prompts. Do not use it on untrusted prompts or repositories.
- Tool output is sanitized before rendering, but third-party model output should still be treated as untrusted.
- No analytics or telemetry are collected. On launch weocode makes one request to GitHub to check for updates; set `WEOCODE_DISABLE_UPDATE_CHECK=1` to skip it. Other network access happens only when talking to your provider, running a shell command, or using `fetch`.

## Development

```bash
npm run build        # compile TypeScript to dist/
npm run dev          # run from source with tsx
npm run typecheck    # type-check without emitting
npm test             # end-to-end + interactive TUI tests against mock providers
```

The test suite starts local mock OpenAI and Anthropic servers and exercises streaming, tool calls, permissions, interrupts, and the setup flow.

## License

MIT
