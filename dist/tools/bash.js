import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import { schema, stringProp, numberProp, requireString, optionalString, optionalNumber, } from "./types.js";
import { singleLine, stripAnsi, truncateMiddle, resolvePath } from "../util.js";
import { isSafeBashCommand } from "./safety.js";
const MAX_TIMEOUT_MS = 600_000;
const DEFAULT_TIMEOUT_MS = 120_000;
const OUTPUT_LIMIT = 30_000;
const MAX_CAPTURE = 2_000_000;
let cachedShell = null;
function findGitBash() {
    const candidates = [
        process.env.WEOCODE_SHELL,
        "C:\\Program Files\\Git\\bin\\bash.exe",
        "C:\\Program Files\\Git\\usr\\bin\\bash.exe",
        "C:\\Program Files (x86)\\Git\\bin\\bash.exe",
        pathJoin(process.env.LOCALAPPDATA, "Programs", "Git", "bin", "bash.exe"),
        pathJoin(process.env.USERPROFILE, "scoop", "apps", "git", "current", "bin", "bash.exe"),
    ].filter((candidate) => Boolean(candidate));
    for (const candidate of candidates) {
        if (candidate === process.env.WEOCODE_SHELL)
            return candidate;
        try {
            if (fs.existsSync(candidate))
                return candidate;
        }
        catch {
            // ignore
        }
    }
    return null;
}
function pathJoin(...parts) {
    if (parts.some((part) => !part))
        return null;
    return parts.join("\\");
}
export function getShell() {
    if (cachedShell)
        return cachedShell;
    if (process.env.WEOCODE_SHELL) {
        cachedShell = process.env.WEOCODE_SHELL;
        return cachedShell;
    }
    if (process.platform === "win32") {
        const gitBash = findGitBash();
        if (gitBash) {
            cachedShell = gitBash;
            return cachedShell;
        }
        cachedShell = process.env.ComSpec || "cmd.exe";
        return cachedShell;
    }
    cachedShell = process.env.SHELL || "/bin/sh";
    return cachedShell;
}
function killTree(pid) {
    if (!pid)
        return;
    if (process.platform === "win32") {
        spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
            stdio: "ignore",
            windowsHide: true,
        });
        return;
    }
    try {
        process.kill(-pid, "SIGKILL");
    }
    catch {
        try {
            process.kill(pid, "SIGKILL");
        }
        catch {
            // process already gone
        }
    }
}
function abortError() {
    const error = new Error("Operation aborted");
    error.name = "AbortError";
    return error;
}
export const bashTool = {
    name: "bash",
    description: "Run a shell command in the working directory. Use for builds, tests, git, package managers, and inspecting the system. Returns combined stdout/stderr and the exit code. Commands have a 120s default timeout (max 600s).",
    parameters: schema({
        command: stringProp("The shell command to run."),
        timeout: numberProp("Timeout in seconds (default 120, max 600)."),
        workdir: stringProp("Optional working directory relative to the project root."),
    }, ["command"]),
    summarize: (input) => singleLine(String(input.command ?? ""), 100),
    approval: (input, ctx) => {
        const command = String(input.command ?? "");
        if (isSafeBashCommand(command))
            return null;
        const workdir = optionalString(input, "workdir");
        const where = workdir ? resolvePath(ctx.cwd, workdir) : ctx.cwd;
        return {
            key: "bash",
            title: singleLine(command, 120),
            detail: `run in ${where}${input.timeout ? ` · timeout ${input.timeout}s` : ""}`,
        };
    },
    async execute(input, ctx) {
        const command = requireString(input, "command");
        const timeoutSec = Math.min(Math.max(optionalNumber(input, "timeout") ?? DEFAULT_TIMEOUT_MS / 1000, 1), MAX_TIMEOUT_MS / 1000);
        const workdirInput = optionalString(input, "workdir");
        const cwd = workdirInput ? resolvePath(ctx.cwd, workdirInput) : ctx.cwd;
        if (!fs.existsSync(cwd) || !fs.statSync(cwd).isDirectory()) {
            return {
                content: `Error: working directory does not exist: ${cwd}`,
                isError: true,
            };
        }
        if (ctx.signal.aborted)
            throw abortError();
        return await new Promise((resolve) => {
            let output = "";
            let captured = 0;
            let dropped = 0;
            let timedOut = false;
            let aborted = false;
            let finished = false;
            const child = spawn(command, {
                cwd,
                shell: getShell(),
                env: {
                    ...process.env,
                    WEOCODE: "1",
                    NO_COLOR: process.env.NO_COLOR ?? "1",
                },
                windowsHide: true,
                detached: process.platform !== "win32",
                stdio: ["ignore", "pipe", "pipe"],
            });
            const append = (chunk) => {
                if (captured >= MAX_CAPTURE) {
                    dropped += chunk.length;
                    return;
                }
                const remaining = MAX_CAPTURE - captured;
                if (chunk.length > remaining) {
                    output += chunk.slice(0, remaining);
                    dropped += chunk.length - remaining;
                    captured = MAX_CAPTURE;
                }
                else {
                    output += chunk;
                    captured += chunk.length;
                }
            };
            child.stdout?.setEncoding("utf8");
            child.stderr?.setEncoding("utf8");
            child.stdout?.on("data", (chunk) => append(chunk));
            child.stderr?.on("data", (chunk) => append(chunk));
            const timer = setTimeout(() => {
                timedOut = true;
                killTree(child.pid);
            }, timeoutSec * 1000);
            const onAbort = () => {
                aborted = true;
                killTree(child.pid);
            };
            ctx.signal.addEventListener("abort", onAbort, { once: true });
            const finish = (exitCode, spawnError) => {
                if (finished)
                    return;
                finished = true;
                clearTimeout(timer);
                ctx.signal.removeEventListener("abort", onAbort);
                if (spawnError) {
                    resolve({
                        content: `Error: could not start shell (${getShell()}): ${spawnError.message}`,
                        isError: true,
                    });
                    return;
                }
                const clean = stripAnsi(output).replace(/\r\n/g, "\n").replace(/\s+$/, "");
                const statusLines = [];
                if (timedOut)
                    statusLines.push(`Command timed out after ${timeoutSec}s and was killed.`);
                if (aborted)
                    statusLines.push("Command was interrupted.");
                statusLines.push(`Exit code: ${exitCode ?? "unknown"}`);
                if (dropped > 0)
                    statusLines.push(`[output truncated: ${dropped} characters dropped]`);
                const content = truncateMiddle([clean || "(no output)", "", ...statusLines].join("\n"), OUTPUT_LIMIT);
                const displaySource = [clean, ...(timedOut ? ["(timed out)"] : [])].filter(Boolean).join("\n");
                resolve({
                    content,
                    isError: (exitCode ?? 0) !== 0 || Boolean(timedOut) || Boolean(aborted),
                    display: truncateMiddle(displaySource || "(no output)", 4000),
                });
            };
            child.on("error", (error) => finish(null, error));
            child.on("close", (code) => finish(code));
        });
    },
};
