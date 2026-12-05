#!/usr/bin/env node
import { jsx as _jsx } from "react/jsx-runtime";
import { render, useApp } from "ink";
import { createInterface } from "node:readline/promises";
import path from "node:path";
import { Agent } from "./agent.js";
import { configFromEnvironment, getActiveConfig, isConfigUsable, loadConfig, } from "./config.js";
import { App } from "./tui/App.js";
import { Onboarding } from "./tui/Onboarding.js";
import { fetchModels, ModelListError } from "./models.js";
import { checkForUpdate, runSelfUpdate } from "./update.js";
import { formatDoctor, runDoctor } from "./doctor.js";
import { exportSession, importSession, listSessions } from "./sessions.js";
import { VERSION } from "./version.js";
import { maskSecret, sanitizeTerminalText, singleLine } from "./util.js";
const HELP = `weocode — a terminal coding agent

Usage
  weocode                    start the interactive terminal UI
  weocode run <prompt>       run a single task non-interactively
  weocode setup              configure provider, API key, and model
  weocode models             list models from the active endpoint
  weocode doctor             check config, network, tools, and instructions
  weocode export [--session id] [--output file]
                             export a saved session to JSON
  weocode import <file>      import a weocode session
  weocode update [--check]   check for and install a newer weocode
  weocode config             show the active configuration

Options
  -y, --yes                  auto-approve tool calls (run only)
  --plan                     read-only plan mode (run only)
  -h, --help                 show this help
  -v, --version              show the version

Environment
  WEOCODE_API_KEY            overrides the stored API key
  WEOCODE_PROVIDER           overrides the active provider
  WEOCODE_MODEL              overrides the active model
  WEOCODE_BASE_URL           overrides the API endpoint
  WEOCODE_HOME               config directory (default ~/.weocode)
  HTTP_PROXY / HTTPS_PROXY   proxy for provider and model requests
`;
function printConfig(config) {
    const active = getActiveConfig(config);
    console.log(`weocode v${VERSION}`);
    console.log(`config    ${active.configPath}`);
    console.log(`provider  ${active.providerName} (${active.providerId}, ${active.api})`);
    console.log(`model     ${active.model || "(not set)"}`);
    console.log(`endpoint  ${active.baseURL || "(not set)"}`);
    console.log(`api key   ${active.apiKey ? maskSecret(active.apiKey) : "(not set)"}`);
}
function loadEffectiveConfig() {
    return loadConfig() ?? configFromEnvironment();
}
async function modelsCommand() {
    const config = loadEffectiveConfig();
    if (!config || !isConfigUsable(config)) {
        console.error("weocode is not configured. Run `weocode setup` first.");
        process.exit(1);
    }
    const active = getActiveConfig(config);
    try {
        const models = await fetchModels({
            api: active.api,
            baseURL: active.baseURL,
            apiKey: active.apiKey,
            providerId: active.providerId,
        });
        if (models.length === 0) {
            console.log(`No models returned by ${active.providerName}.`);
            return;
        }
        console.log(`${active.providerName} · ${active.baseURL}`);
        console.log("");
        for (const model of models)
            console.log(model.id);
        console.log("");
        console.log(`${models.length} ${models.length === 1 ? "model" : "models"}`);
    }
    catch (error) {
        if (error instanceof ModelListError) {
            console.error(`weocode: ${error.message}`);
            if (error.hint)
                console.error(`  ${error.hint}`);
        }
        else {
            console.error(`weocode: ${error.message}`);
        }
        process.exitCode = 1;
    }
}
async function doctorCommand() {
    const report = await runDoctor({ cwd: process.cwd() });
    console.log(formatDoctor(report));
    if (!report.ok)
        process.exitCode = 1;
}
function exportCommand(args) {
    let sessionId = "";
    let output = "";
    for (let index = 0; index < args.length; index += 1) {
        if ((args[index] === "--session" || args[index] === "-s") && args[index + 1]) {
            sessionId = args[index + 1];
            index += 1;
        }
        else if ((args[index] === "--output" || args[index] === "-o") && args[index + 1]) {
            output = args[index + 1];
            index += 1;
        }
    }
    const sessions = listSessions();
    const id = sessionId || sessions[0]?.id;
    if (!id) {
        console.error("weocode: no saved sessions to export.");
        process.exitCode = 1;
        return;
    }
    const file = path.resolve(output || `weocode-session-${id}.json`);
    const exported = exportSession(id, file);
    if (!exported) {
        console.error(`weocode: could not export session ${id}.`);
        process.exitCode = 1;
        return;
    }
    console.log(`Exported ${exported.title}`);
    console.log(`  ${file}`);
}
function importCommand(file) {
    if (!file) {
        console.error("Usage: weocode import <file>");
        process.exitCode = 1;
        return;
    }
    try {
        const session = importSession(path.resolve(file));
        console.log(`Imported ${session.title}`);
        console.log(`  ${session.id}`);
    }
    catch (error) {
        console.error(`weocode: could not import ${file}: ${error.message}`);
        process.exitCode = 1;
    }
}
async function updateCommand(checkOnly, force) {
    console.log("Checking for updates…");
    const info = await checkForUpdate();
    if (!info) {
        if (checkOnly) {
            console.error("weocode: could not check for updates. Check your connection and try again.");
            process.exitCode = 1;
            return;
        }
        console.log("Could not check for updates. Installing the latest release anyway…");
    }
    else {
        if (!info.available && !force) {
            console.log(`weocode v${VERSION} is up to date.`);
            return;
        }
        if (info.available) {
            console.log(`Update available: v${VERSION} → v${info.latest}`);
        }
        if (checkOnly) {
            if (info.available)
                console.log("Run `weocode update` to install it.");
            return;
        }
    }
    console.log("");
    const result = await runSelfUpdate((message) => console.log(message));
    console.log("");
    console.log(result.ok ? `✓ ${result.message}` : `✗ ${result.message}`);
    if (!result.ok)
        process.exitCode = 1;
}
function SetupApp({ initialConfig, onSaved, }) {
    const { exit } = useApp();
    return (_jsx(Onboarding, { initialConfig: initialConfig, onComplete: (config) => {
            onSaved(config);
            exit();
        }, onCancel: () => exit() }));
}
async function setupCommand() {
    requireTty("setup");
    const initialConfig = loadEffectiveConfig();
    let saved = null;
    const instance = render(_jsx(SetupApp, { initialConfig: initialConfig, onSaved: (config) => (saved = config) }), { alternateScreen: true, exitOnCtrlC: false, patchConsole: true });
    await instance.waitUntilExit();
    if (saved) {
        const active = getActiveConfig(saved);
        console.log("");
        console.log(`✓ weocode is ready`);
        console.log(`  ${active.providerName} · ${active.model}`);
        console.log(`  ${active.configPath}`);
    }
}
function chatCommand() {
    requireTty("the interactive UI");
    const config = loadEffectiveConfig();
    const instance = render(_jsx(App, { initialConfig: config, cwd: process.cwd() }), {
        alternateScreen: true,
        exitOnCtrlC: false,
        patchConsole: true,
        maxFps: 30,
    });
    const shutdown = () => instance.unmount();
    process.once("SIGTERM", shutdown);
    process.once("SIGINT", shutdown);
    instance
        .waitUntilExit()
        .catch((error) => {
        console.error(error);
        process.exitCode = 1;
    })
        .finally(() => {
        process.removeListener("SIGTERM", shutdown);
        process.removeListener("SIGINT", shutdown);
    });
}
function requireTty(action) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
        console.error(`weocode: ${action} requires an interactive terminal.`);
        console.error('Use `weocode run "your task"` for non-interactive use.');
        process.exit(1);
    }
}
async function readStdin() {
    if (process.stdin.isTTY)
        return "";
    let data = "";
    process.stdin.setEncoding("utf8");
    for await (const chunk of process.stdin)
        data += chunk;
    return data.trim();
}
async function runCommand(prompt, autoYes, planMode = false) {
    const config = loadEffectiveConfig();
    if (!config || !isConfigUsable(config)) {
        console.error("weocode is not configured. Run `weocode setup` first.");
        process.exit(1);
    }
    const active = getActiveConfig(config);
    const readlineRef = { current: null };
    const controller = new AbortController();
    let interrupts = 0;
    const onSigint = () => {
        interrupts++;
        if (interrupts === 1) {
            process.stderr.write("\nInterrupting…\n");
            controller.abort();
        }
        else {
            process.exit(130);
        }
    };
    process.on("SIGINT", onSigint);
    const askPermission = async (request) => {
        if (autoYes)
            return "always";
        if (!process.stdin.isTTY) {
            process.stderr.write(`  denied (non-interactive): ${request.title}\n`);
            return "deny";
        }
        if (!readlineRef.current) {
            readlineRef.current = createInterface({ input: process.stdin, output: process.stderr });
        }
        const rl = readlineRef.current;
        const answer = await new Promise((resolve) => {
            let settled = false;
            const finish = (value) => {
                if (settled)
                    return;
                settled = true;
                controller.signal.removeEventListener("abort", onAbort);
                resolve(value);
            };
            const onAbort = () => {
                try {
                    readlineRef.current?.close();
                    readlineRef.current = null;
                }
                catch {
                    // ignore
                }
                finish("n");
            };
            if (controller.signal.aborted) {
                finish("n");
                return;
            }
            controller.signal.addEventListener("abort", onAbort, { once: true });
            rl.question(`\n  Allow ${request.key}? ${request.title}\n  [y] once  [a] always  [n] deny > `)
                .then((value) => finish(value.trim().toLowerCase()))
                .catch(() => finish("n"));
        });
        if (answer === "a")
            return "always";
        if (answer === "y")
            return "once";
        return "deny";
    };
    const askQuestion = async (request) => {
        if (!process.stdin.isTTY) {
            return "No interactive user is available. Choose a reasonable default and continue.";
        }
        if (!readlineRef.current) {
            readlineRef.current = createInterface({ input: process.stdin, output: process.stderr });
        }
        const rl = readlineRef.current;
        process.stderr.write(`\n  ${request.question}\n`);
        request.options.forEach((option, index) => {
            process.stderr.write(`  ${index + 1}. ${option.label}${option.description ? ` — ${option.description}` : ""}\n`);
        });
        const answer = await new Promise((resolve) => {
            let settled = false;
            const finish = (value) => {
                if (settled)
                    return;
                settled = true;
                controller.signal.removeEventListener("abort", onAbort);
                resolve(value);
            };
            const onAbort = () => {
                try {
                    readlineRef.current?.close();
                    readlineRef.current = null;
                }
                catch {
                    // ignore
                }
                finish("The user cancelled the question.");
            };
            if (controller.signal.aborted) {
                finish("The user cancelled the question.");
                return;
            }
            controller.signal.addEventListener("abort", onAbort, { once: true });
            rl.question("  choose 1-N or type an answer > ")
                .then((value) => finish(value.trim()))
                .catch(() => finish(""));
        });
        const choice = Number.parseInt(answer, 10);
        if (Number.isInteger(choice) && choice >= 1 && choice <= request.options.length) {
            return request.options[choice - 1].label;
        }
        return answer || request.options[0].label;
    };
    const agent = new Agent({
        active,
        cwd: process.cwd(),
        onPermission: askPermission,
        onQuestion: askQuestion,
        planMode,
    });
    process.stderr.write(`\nweocode · ${active.providerName} · ${active.model}\n\n`);
    let wroteText = false;
    let printedReasoning = false;
    let lastOutputChar = "\n";
    const handleEvent = (event) => {
        switch (event.type) {
            case "assistant_start":
                break;
            case "reasoning_delta":
                if (!printedReasoning && process.stderr.isTTY) {
                    process.stderr.write("  thinking…\n");
                    printedReasoning = true;
                }
                break;
            case "text_delta":
                process.stdout.write(event.delta);
                lastOutputChar = event.delta.at(-1) ?? lastOutputChar;
                wroteText = true;
                break;
            case "assistant_done":
                if (event.text.trim() && lastOutputChar !== "\n") {
                    process.stdout.write("\n");
                    lastOutputChar = "\n";
                }
                break;
            case "tool_start": {
                const input = event.call.input;
                const detail = event.call.name === "bash"
                    ? String(input.command ?? "")
                    : String(input.filePath ?? input.url ?? input.pattern ?? input.path ?? "");
                process.stderr.write(`  ● ${event.call.name}${detail ? ` ${singleLine(sanitizeTerminalText(detail), 100)}` : ""}\n`);
                break;
            }
            case "tool_end": {
                const status = event.isError ? "✗" : "✓";
                process.stderr.write(`  ${status} ${event.call.name} (${Math.round(event.durationMs / 100) / 10}s)\n`);
                const output = event.display ?? event.content;
                if (output) {
                    const lines = sanitizeTerminalText(output).split("\n");
                    const max = 12;
                    for (const line of lines.slice(0, max)) {
                        process.stderr.write(`    ${line}\n`);
                    }
                    if (lines.length > max)
                        process.stderr.write(`    … ${lines.length - max} more lines\n`);
                }
                break;
            }
            case "notice":
                process.stderr.write(`  · ${event.message}\n`);
                break;
            case "error":
                process.stderr.write(`\n  ✗ error: ${event.message}\n`);
                if (event.hint)
                    process.stderr.write(`    ${event.hint}\n`);
                break;
            case "done":
                break;
        }
    };
    try {
        const outcome = await agent.run(prompt, controller.signal, handleEvent);
        if (wroteText && lastOutputChar !== "\n")
            process.stdout.write("\n");
        readlineRef.current?.close();
        process.removeListener("SIGINT", onSigint);
        if (outcome.status === "error")
            process.exitCode = 1;
        if (outcome.status === "aborted")
            process.exitCode = 130;
    }
    finally {
        readlineRef.current?.close();
        process.removeListener("SIGINT", onSigint);
    }
}
async function main() {
    process.title = "weocode";
    const argv = process.argv.slice(2);
    if (argv.includes("--help") || argv.includes("-h")) {
        console.log(HELP);
        return;
    }
    if (argv.includes("--version") || argv.includes("-v")) {
        console.log(`weocode ${VERSION}`);
        return;
    }
    let autoYes = false;
    let planMode = false;
    const filtered = argv.filter((argument) => {
        if (argument === "--yes" || argument === "-y") {
            autoYes = true;
            return false;
        }
        if (argument === "--plan") {
            planMode = true;
            return false;
        }
        return true;
    });
    const command = filtered[0];
    if (command === "setup") {
        await setupCommand();
        return;
    }
    if (command === "models") {
        await modelsCommand();
        return;
    }
    if (command === "doctor") {
        await doctorCommand();
        return;
    }
    if (command === "export") {
        exportCommand(filtered.slice(1));
        return;
    }
    if (command === "import") {
        importCommand(filtered[1] ?? "");
        return;
    }
    if (command === "update") {
        await updateCommand(filtered.includes("--check"), filtered.includes("--force"));
        return;
    }
    if (command === "config") {
        const config = loadEffectiveConfig();
        if (!config) {
            console.error("weocode is not configured. Run `weocode setup` first.");
            process.exit(1);
        }
        printConfig(config);
        return;
    }
    if (command === "run") {
        const prompt = filtered.slice(1).join(" ").trim() || (await readStdin());
        if (!prompt) {
            console.error('Usage: weocode run "your task"');
            process.exit(1);
        }
        await runCommand(prompt, autoYes, planMode);
        return;
    }
    if (command && command.startsWith("-")) {
        console.error(`Unknown option: ${command}\n\n${HELP}`);
        process.exit(1);
    }
    if (command && command !== "") {
        const prompt = filtered.join(" ").trim();
        if (prompt) {
            await runCommand(prompt, autoYes, planMode);
            return;
        }
    }
    chatCommand();
}
main().catch((error) => {
    console.error(error);
    process.exit(1);
});
