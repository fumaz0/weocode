import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { getActiveConfig, getConfigPath, isConfigUsable, loadConfig } from "./config.js";
import { fetchModels, ModelListError } from "./models.js";
import { getSessionsDir, listSessions } from "./sessions.js";
import { loadInstructions } from "./instructions.js";
import { getShell } from "./tools/bash.js";
import { VERSION } from "./version.js";
function commandVersion(command, args) {
    try {
        const result = spawnSync(command, args, {
            encoding: "utf8",
            timeout: 5_000,
            windowsHide: true,
        });
        if (result.status !== 0)
            return null;
        return (result.stdout || "").trim().split(/\r?\n/)[0] || null;
    }
    catch {
        return null;
    }
}
export async function runDoctor(options = {}) {
    const cwd = options.cwd ?? process.cwd();
    const checks = [];
    checks.push({ label: "weocode", status: "ok", detail: `v${VERSION}` });
    const major = Number(process.versions.node.split(".")[0]);
    checks.push({
        label: "Node.js",
        status: major >= 22 ? "ok" : "fail",
        detail: process.version,
        hint: major >= 22 ? undefined : "Install Node.js 22 or newer: https://nodejs.org",
    });
    const git = commandVersion("git", ["--version"]);
    checks.push({
        label: "Git",
        status: git ? "ok" : "warn",
        detail: git ?? "not found",
        hint: git ? undefined : "Install Git for repository work and updates.",
    });
    const shell = getShell();
    const shellExists = shell === process.env.ComSpec || fs.existsSync(shell);
    checks.push({
        label: "Shell",
        status: shellExists ? "ok" : "warn",
        detail: shell,
        hint: shellExists ? undefined : "Set WEOCODE_SHELL to an existing shell.",
    });
    const config = loadConfig();
    if (!config) {
        checks.push({
            label: "Config",
            status: "fail",
            detail: getConfigPath(),
            hint: "Run `weocode setup` to create it.",
        });
    }
    else {
        checks.push({ label: "Config", status: "ok", detail: getConfigPath() });
        const active = getActiveConfig(config);
        checks.push({
            label: "Provider",
            status: "ok",
            detail: `${active.providerName} · ${active.model || "(no model)"}`,
        });
        checks.push({
            label: "Endpoint",
            status: active.baseURL ? "ok" : "fail",
            detail: active.baseURL || "(not set)",
            hint: active.baseURL ? undefined : "Set a base URL in setup.",
        });
        const keyOk = Boolean(active.apiKey) || active.provider.keyOptional;
        checks.push({
            label: "API key",
            status: keyOk ? "ok" : "fail",
            detail: active.apiKey
                ? `set (${active.apiKey.length} chars)`
                : active.provider.keyOptional
                    ? "optional"
                    : "missing",
            hint: keyOk ? undefined : "Add an API key in setup.",
        });
        if (options.checkNetwork !== false && isConfigUsable(config)) {
            try {
                const models = await fetchModels({
                    api: active.api,
                    baseURL: active.baseURL,
                    apiKey: active.apiKey,
                    providerId: active.providerId,
                    timeoutMs: 20_000,
                });
                checks.push({
                    label: "Models",
                    status: "ok",
                    detail: `${models.length} ${models.length === 1 ? "model" : "models"} from ${active.baseURL}`,
                });
            }
            catch (error) {
                const hint = error instanceof ModelListError ? error.hint : undefined;
                checks.push({
                    label: "Models",
                    status: "fail",
                    detail: error.message || String(error),
                    hint: hint ?? "Check the endpoint, API key, network, and proxy.",
                });
            }
        }
        else if (!isConfigUsable(config)) {
            checks.push({ label: "Models", status: "warn", detail: "skipped (configuration incomplete)" });
        }
    }
    const proxy = process.env.HTTPS_PROXY || process.env.HTTP_PROXY || process.env.ALL_PROXY || "";
    checks.push({
        label: "Proxy",
        status: "ok",
        detail: proxy || "not set",
        hint: proxy ? undefined : "No proxy configured. Set HTTPS_PROXY if your network needs one.",
    });
    try {
        fs.mkdirSync(getSessionsDir(), { recursive: true, mode: 0o700 });
        checks.push({
            label: "Sessions",
            status: "ok",
            detail: `${listSessions().length} saved in ${getSessionsDir()}`,
        });
    }
    catch (error) {
        checks.push({
            label: "Sessions",
            status: "warn",
            detail: getSessionsDir(),
            hint: error.message,
        });
    }
    const instructions = loadInstructions(cwd);
    checks.push({
        label: "Instructions",
        status: "ok",
        detail: instructions.length > 0
            ? instructions.map((file) => path.basename(file.path)).join(", ")
            : "none",
        hint: instructions.length > 0
            ? undefined
            : "Add AGENTS.md to the project to give weocode project rules.",
    });
    return { checks, ok: checks.every((check) => check.status !== "fail") };
}
export function formatDoctor(report) {
    const width = Math.max(...report.checks.map((check) => check.label.length)) + 2;
    const lines = ["weocode doctor", ""];
    for (const check of report.checks) {
        const icon = check.status === "ok" ? "✓" : check.status === "warn" ? "!" : "✗";
        lines.push(`${icon} ${check.label.padEnd(width)}${check.detail}`);
        if (check.hint)
            lines.push(`  ${" ".repeat(width)}${check.hint}`);
    }
    const warnings = report.checks.filter((check) => check.status === "warn").length;
    const failures = report.checks.filter((check) => check.status === "fail").length;
    lines.push("");
    lines.push(failures > 0
        ? `${failures} error${failures === 1 ? "" : "s"}, ${warnings} warning${warnings === 1 ? "" : "s"}.`
        : warnings > 0
            ? `OK with ${warnings} warning${warnings === 1 ? "" : "s"}.`
            : "All checks passed.");
    return lines.join("\n");
}
