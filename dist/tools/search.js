import { spawnSync } from "node:child_process";
import fsp from "node:fs/promises";
import path from "node:path";
import { schema, stringProp, booleanProp, requireString, optionalString, optionalBoolean, errorResult, } from "./types.js";
import { displayPath, isBinary, resolvePath, truncateMiddle } from "../util.js";
const MATCH_LIMIT = 200;
const FILE_SIZE_LIMIT = 1024 * 1024;
const WALK_FILE_LIMIT = 5000;
const OUTPUT_LIMIT = 24_000;
let ripgrepAvailable = null;
function hasRipgrep() {
    if (ripgrepAvailable !== null)
        return ripgrepAvailable;
    try {
        const result = spawnSync("rg", ["--version"], { stdio: "ignore", windowsHide: true });
        ripgrepAvailable = result.status === 0;
    }
    catch {
        ripgrepAvailable = false;
    }
    return ripgrepAvailable;
}
function globToRegExp(pattern) {
    const normalized = pattern.replace(/\\/g, "/");
    let out = "";
    let inBraces = false;
    for (let i = 0; i < normalized.length; i++) {
        const char = normalized[i];
        if (char === "*") {
            if (normalized[i + 1] === "*") {
                i++;
                if (normalized[i + 1] === "/") {
                    i++;
                    out += "(?:[^/]+/)*";
                }
                else {
                    out += ".*";
                }
            }
            else {
                out += "[^/]*";
            }
        }
        else if (char === "?") {
            out += "[^/]";
        }
        else if (char === "{") {
            inBraces = true;
            out += "(?:";
        }
        else if (char === "}" && inBraces) {
            inBraces = false;
            out += ")";
        }
        else if (char === "," && inBraces) {
            out += "|";
        }
        else if ("\\^$+.[\]()|".includes(char)) {
            out += `\\${char}`;
        }
        else {
            out += char;
        }
    }
    return new RegExp(`^${out}$`);
}
function matchesInclude(relativePath, include) {
    const normalized = relativePath.split(path.sep).join("/");
    const target = include.includes("/") ? normalized : path.basename(normalized);
    return globToRegExp(include).test(target);
}
async function walkFiles(root, include, signal, files) {
    const stack = [root];
    while (stack.length > 0 && files.length < WALK_FILE_LIMIT && !signal.aborted) {
        const dir = stack.pop();
        let entries;
        try {
            entries = await fsp.readdir(dir, { withFileTypes: true });
        }
        catch {
            continue;
        }
        for (const entry of entries) {
            if (files.length >= WALK_FILE_LIMIT || signal.aborted)
                break;
            if (entry.name === "node_modules" || entry.name === ".git")
                continue;
            const absolute = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                stack.push(absolute);
            }
            else if (entry.isFile()) {
                const relative = displayPath(root, absolute);
                if (include && !matchesInclude(relative, include))
                    continue;
                files.push(absolute);
            }
        }
    }
}
export const grepTool = {
    name: "grep",
    description: "Search file contents with a regular expression. Returns path:line: matching lines. Skips node_modules and .git by default. Use the include parameter to filter files by glob (e.g. '*.ts').",
    parameters: schema({
        pattern: stringProp("Regular expression to search for."),
        path: stringProp("File or directory to search. Defaults to the project root."),
        include: stringProp("Only search files matching this glob, e.g. '*.ts'."),
        ignoreCase: booleanProp("Case-insensitive search. Default false."),
    }, ["pattern"]),
    summarize: (input) => String(input.pattern ?? ""),
    async execute(input, ctx) {
        const pattern = requireString(input, "pattern");
        const searchInput = optionalString(input, "path") || ".";
        const include = optionalString(input, "include");
        const ignoreCase = optionalBoolean(input, "ignoreCase") ?? false;
        const abs = resolvePath(ctx.cwd, searchInput);
        try {
            await fsp.stat(abs);
        }
        catch {
            return errorResult(`path not found: ${searchInput}`);
        }
        if (hasRipgrep()) {
            const args = [
                "--line-number",
                "--no-heading",
                "--with-filename",
                "--color",
                "never",
                "--max-columns",
                "300",
                "--max-columns-preview",
                "--max-count",
                String(MATCH_LIMIT),
            ];
            if (ignoreCase)
                args.push("--ignore-case");
            if (include)
                args.push("--glob", include);
            args.push("--", pattern, searchInput);
            const result = spawnSync("rg", args, {
                cwd: ctx.cwd,
                encoding: "utf8",
                windowsHide: true,
                maxBuffer: 8 * 1024 * 1024,
                timeout: 30_000,
            });
            if (result.error)
                return errorResult(`ripgrep failed: ${result.error.message}`);
            const stdout = (result.stdout ?? "").trimEnd();
            if (result.status === 1) {
                return {
                    content: `No matches for /${pattern}/ in ${searchInput}${include ? ` (include: ${include})` : ""}.`,
                };
            }
            if (result.status !== 0) {
                return errorResult(`ripgrep failed: ${(result.stderr ?? "").trim() || `exit ${result.status}`}`);
            }
            if (!stdout)
                return { content: "No matches." };
            const lines = stdout.split("\n").filter(Boolean);
            const body = lines.slice(0, MATCH_LIMIT * 4).join("\n");
            const header = lines.length >= MATCH_LIMIT ? `${MATCH_LIMIT}+ matches` : `${lines.length} matches`;
            return {
                content: truncateMiddle(`${header} for /${pattern}/:\n${body}`, OUTPUT_LIMIT),
                display: lines.slice(0, 25).join("\n") + (lines.length > 25 ? `\n… ${lines.length - 25} more lines` : ""),
            };
        }
        let regex;
        try {
            regex = new RegExp(pattern, ignoreCase ? "i" : "");
        }
        catch (error) {
            return errorResult(`invalid regular expression: ${error.message}`);
        }
        const stat = await fsp.stat(abs);
        const files = [];
        if (stat.isFile())
            files.push(abs);
        else
            await walkFiles(abs, include, ctx.signal, files);
        const matches = [];
        for (const file of files) {
            if (ctx.signal.aborted || matches.length >= MATCH_LIMIT)
                break;
            let fileStat;
            try {
                fileStat = await fsp.stat(file);
            }
            catch {
                continue;
            }
            if (fileStat.size > FILE_SIZE_LIMIT)
                continue;
            let buffer;
            try {
                buffer = await fsp.readFile(file);
            }
            catch {
                continue;
            }
            if (isBinary(buffer))
                continue;
            const lines = buffer.toString("utf8").split("\n");
            for (let i = 0; i < lines.length && matches.length < MATCH_LIMIT; i++) {
                const line = lines[i];
                if (line.length > 500) {
                    if (!regex.test(line.slice(0, 500)))
                        continue;
                }
                else if (!regex.test(line)) {
                    continue;
                }
                matches.push({
                    file: displayPath(ctx.cwd, file).split(path.sep).join("/"),
                    line: i + 1,
                    text: line.trimEnd().slice(0, 300),
                });
            }
        }
        if (matches.length === 0) {
            return {
                content: `No matches for /${pattern}/ in ${searchInput}${include ? ` (include: ${include})` : ""}.`,
            };
        }
        const lines = matches.map((match) => `${match.file}:${match.line}: ${match.text}`);
        return {
            content: truncateMiddle(`${matches.length} matches for /${pattern}/:\n${lines.join("\n")}`, OUTPUT_LIMIT),
            display: lines.slice(0, 25).join("\n") + (lines.length > 25 ? `\n… ${lines.length - 25} more lines` : ""),
        };
    },
};
