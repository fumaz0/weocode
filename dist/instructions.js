import fs from "node:fs";
import path from "node:path";
import { getConfigDir } from "./config.js";
import { isHomeDirectory, projectDirectories } from "./workspace.js";
const INSTRUCTION_NAMES = ["AGENTS.md", "WEOCODE.md", "CLAUDE.md"];
const MAX_FILE_BYTES = 20_000;
const MAX_TOTAL_BYTES = 50_000;
function readInstruction(file) {
    try {
        const stat = fs.statSync(file);
        if (!stat.isFile())
            return null;
        const raw = fs.readFileSync(file, "utf8").trim();
        if (!raw)
            return null;
        return raw.length > MAX_FILE_BYTES
            ? `${raw.slice(0, MAX_FILE_BYTES)}\n… (truncated)`
            : raw;
    }
    catch {
        return null;
    }
}
function parentDirectories(cwd) {
    return projectDirectories(cwd);
}
/**
 * Loads global and project instruction files. Global instructions come first;
 * project files run from the repository root towards the working directory so
 * the closest file wins.
 */
export function loadInstructions(cwd) {
    const files = [];
    const seen = new Set();
    const add = (file) => {
        const resolved = path.resolve(file);
        if (seen.has(resolved))
            return;
        seen.add(resolved);
        const content = readInstruction(resolved);
        if (content)
            files.push({ path: resolved, content });
    };
    add(path.join(getConfigDir(), "AGENTS.md"));
    for (const dir of parentDirectories(cwd)) {
        if (isHomeDirectory(dir))
            continue;
        for (const name of INSTRUCTION_NAMES)
            add(path.join(dir, name));
    }
    const limited = [];
    let total = 0;
    for (const file of files) {
        if (total >= MAX_TOTAL_BYTES)
            break;
        const remaining = MAX_TOTAL_BYTES - total;
        const content = file.content.length > remaining
            ? `${file.content.slice(0, remaining)}\n… (truncated)`
            : file.content;
        limited.push({ path: file.path, content });
        total += content.length;
    }
    return limited;
}
export function formatInstructions(files) {
    if (files.length === 0)
        return "";
    const sections = files.map((file) => `## ${file.path}\n\n${file.content}`).join("\n\n");
    return `
# Project instructions

The following files were found in the workspace. Follow them; when they conflict with general advice, the project files win.

${sections}
`;
}
