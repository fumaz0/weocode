import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { schema, stringProp, numberProp, booleanProp, requireString, optionalString, optionalNumber, optionalBoolean, errorResult, } from "./types.js";
import { displayPath, formatBytes, isBinary, resolvePath, truncate, } from "../util.js";
const READ_CHAR_LIMIT = 120_000;
const READ_FILE_LIMIT = 5 * 1024 * 1024;
function leadingIndent(line) {
    return /^[ \t]*/.exec(line)?.[0] ?? "";
}
function reindent(text, fromIndent, toIndent) {
    if (fromIndent === toIndent)
        return text;
    const lines = text.split("\n");
    if (!fromIndent) {
        // The model omitted the leading indentation. Restore it on the first
        // non-empty line and leave inner lines alone so we do not over-indent.
        const index = lines.findIndex((line) => line.trim() !== "");
        if (index !== -1)
            lines[index] = toIndent + lines[index];
        return lines.join("\n");
    }
    return lines
        .map((line) => {
        if (line.trim() === "")
            return line;
        return line.startsWith(fromIndent) ? toIndent + line.slice(fromIndent.length) : line;
    })
        .join("\n");
}
/**
 * Match a block while tolerating differences in indentation and trailing
 * whitespace, which models routinely get slightly wrong. Returns null unless
 * the block matches exactly one place.
 */
function findLooseMatch(original, oldString, newString) {
    const fileLines = original.split("\n");
    const oldLines = oldString.split("\n");
    const key = (line) => line.replace(/\r$/, "").trim();
    const variants = [oldLines];
    // If the model added a trailing newline that the file does not have, retry
    // without the final empty line.
    if (oldLines.length > 1 && oldLines[oldLines.length - 1] === "") {
        variants.push(oldLines.slice(0, -1));
    }
    for (const variant of variants) {
        if (variant.length === 0)
            continue;
        const keys = variant.map(key);
        let start = -1;
        let matches = 0;
        for (let i = 0; i + keys.length <= fileLines.length; i += 1) {
            let ok = true;
            for (let j = 0; j < keys.length; j += 1) {
                if (key(fileLines[i + j] ?? "") !== keys[j]) {
                    ok = false;
                    break;
                }
            }
            if (ok) {
                matches += 1;
                start = i;
                if (matches > 1)
                    break;
            }
        }
        if (matches === 0)
            continue;
        if (matches > 1)
            return "ambiguous";
        const end = start + variant.length;
        const text = fileLines.slice(start, end).join("\n");
        const oldIndent = leadingIndent(oldLines[0] ?? "");
        const fileIndent = leadingIndent(fileLines[start] ?? "");
        let replacement = reindent(newString, oldIndent, fileIndent);
        if (variant.length < oldLines.length) {
            replacement = replacement.replace(/\r?\n$/, "");
        }
        return { text, replacement };
    }
    return null;
}
function diffLines(oldText, newText, maxLines = 60) {
    const oldLines = oldText.split("\n");
    const newLines = newText.split("\n");
    let prefix = 0;
    while (prefix < oldLines.length &&
        prefix < newLines.length &&
        oldLines[prefix] === newLines[prefix]) {
        prefix++;
    }
    let suffix = 0;
    while (suffix < oldLines.length - prefix &&
        suffix < newLines.length - prefix &&
        oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) {
        suffix++;
    }
    const removed = oldLines.slice(prefix, oldLines.length - suffix);
    const added = newLines.slice(prefix, newLines.length - suffix);
    const lines = [];
    const contextStart = Math.max(0, prefix - 2);
    for (let i = contextStart; i < prefix; i++)
        lines.push(`  ${oldLines[i]}`);
    for (const line of removed)
        lines.push(`- ${line}`);
    for (const line of added)
        lines.push(`+ ${line}`);
    const contextEnd = Math.min(oldLines.length, oldLines.length - suffix + 2);
    for (let i = oldLines.length - suffix; i < contextEnd; i++)
        lines.push(`  ${oldLines[i]}`);
    if (lines.length > maxLines) {
        lines.length = maxLines;
        lines.push(`… diff truncated`);
    }
    return lines.join("\n");
}
export const readTool = {
    name: "read",
    description: "Read a text file. Returns the file content with a header showing the line range. Use offset and limit for large files. Always read a file before editing it.",
    parameters: schema({
        filePath: stringProp("Path to the file, relative to the project root or absolute."),
        offset: numberProp("1-based line number to start reading from."),
        limit: numberProp("Maximum number of lines to return (default 2000)."),
    }, ["filePath"]),
    summarize: (input) => String(input.filePath ?? ""),
    async execute(input, ctx) {
        const filePath = requireString(input, "filePath");
        const abs = resolvePath(ctx.cwd, filePath);
        const shown = displayPath(ctx.cwd, abs);
        let stat;
        try {
            stat = await fsp.stat(abs);
        }
        catch {
            return errorResult(`file not found: ${shown}`);
        }
        if (stat.isDirectory()) {
            return errorResult(`${shown} is a directory. Use the list tool instead.`);
        }
        if (!stat.isFile()) {
            return errorResult(`${shown} is not a regular file.`);
        }
        if (stat.size > READ_FILE_LIMIT) {
            return errorResult(`${shown} is too large (${formatBytes(stat.size)}). Use offset/limit or grep instead.`);
        }
        const buffer = await fsp.readFile(abs);
        if (isBinary(buffer))
            return errorResult(`${shown} looks like a binary file.`);
        const text = buffer.toString("utf8");
        if (text.length === 0)
            return { content: `File: ${shown} (empty file)` };
        const lines = text.split("\n");
        if (lines[lines.length - 1] === "")
            lines.pop();
        const total = lines.length;
        const offset = Math.max(1, Math.floor(optionalNumber(input, "offset") ?? 1));
        const limit = Math.max(1, Math.min(5000, Math.floor(optionalNumber(input, "limit") ?? 2000)));
        if (offset > total) {
            return errorResult(`offset ${offset} is past the end of ${shown} (${total} lines).`);
        }
        const end = Math.min(total, offset + limit - 1);
        const selected = lines.slice(offset - 1, end);
        const header = offset === 1 && end === total
            ? `File: ${shown} (${total} lines)`
            : `File: ${shown} (lines ${offset}-${end} of ${total})`;
        const footer = end < total ? `\n… ${total - end} more lines. Use offset=${end + 1} to continue.` : "";
        return {
            content: truncate(`${header}\n${selected.join("\n")}${footer}`, READ_CHAR_LIMIT),
            display: `${selected.slice(0, 12).join("\n")}${selected.length > 12 ? `\n… ${selected.length - 12} more lines` : ""}`,
        };
    },
};
export const writeTool = {
    name: "write",
    description: "Create or overwrite a file with the given content. Parent directories are created automatically. Prefer the edit tool for small changes to existing files.",
    parameters: schema({
        filePath: stringProp("Path to the file, relative to the project root or absolute."),
        content: stringProp("The full file content to write."),
    }, ["filePath", "content"]),
    summarize: (input) => String(input.filePath ?? ""),
    async execute(input, ctx) {
        const filePath = requireString(input, "filePath");
        const content = typeof input.content === "string" ? input.content : undefined;
        if (content === undefined)
            return errorResult("Missing required string argument: content");
        if (Buffer.byteLength(content) > 10 * 1024 * 1024) {
            return errorResult("content is larger than 10 MB; refusing to write.");
        }
        const abs = resolvePath(ctx.cwd, filePath);
        const shown = displayPath(ctx.cwd, abs);
        const existed = fs.existsSync(abs);
        if (existed && fs.statSync(abs).isDirectory()) {
            return errorResult(`${shown} is a directory.`);
        }
        try {
            await fsp.mkdir(path.dirname(abs), { recursive: true });
            await fsp.writeFile(abs, content, "utf8");
        }
        catch (error) {
            return errorResult(`could not write ${shown}: ${error.message}`);
        }
        const lineCount = content.length === 0 ? 0 : content.split("\n").length;
        return {
            content: `${existed ? "Updated" : "Created"} ${shown} (${formatBytes(Buffer.byteLength(content))}, ${lineCount} lines).`,
            display: `${existed ? "updated" : "created"} ${shown} · ${formatBytes(Buffer.byteLength(content))}`,
        };
    },
};
export const editTool = {
    name: "edit",
    description: "Replace a string in an existing file. Matching is exact first; if that fails, differences in indentation and trailing whitespace are tolerated. oldString must match exactly once unless replaceAll is true. Include enough surrounding context to make the match unique.",
    parameters: schema({
        filePath: stringProp("Path to the file, relative to the project root or absolute."),
        oldString: stringProp("Text to replace. Exact match is preferred."),
        newString: stringProp("Replacement text. Use an empty string to delete."),
        replaceAll: booleanProp("Replace every occurrence instead of requiring a unique match."),
    }, ["filePath", "oldString", "newString"]),
    summarize: (input) => String(input.filePath ?? ""),
    async execute(input, ctx) {
        const filePath = requireString(input, "filePath");
        const oldString = requireString(input, "oldString");
        const newString = typeof input.newString === "string" ? input.newString : "";
        const replaceAll = optionalBoolean(input, "replaceAll") ?? false;
        const abs = resolvePath(ctx.cwd, filePath);
        const shown = displayPath(ctx.cwd, abs);
        if (oldString === newString)
            return errorResult("oldString and newString are identical.");
        let original;
        try {
            original = await fsp.readFile(abs, "utf8");
        }
        catch {
            return errorResult(`file not found: ${shown}`);
        }
        let needle = oldString;
        let replacement = newString;
        let count = original.split(needle).length - 1;
        if (count === 0 && original.includes("\r\n") && !oldString.includes("\r\n")) {
            const crlfNeedle = oldString.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
            const crlfCount = original.split(crlfNeedle).length - 1;
            if (crlfCount > 0) {
                needle = crlfNeedle;
                replacement = newString.replace(/\r\n/g, "\n").replace(/\n/g, "\r\n");
                count = crlfCount;
            }
        }
        else if (count === 0 && !original.includes("\r\n") && oldString.includes("\r\n")) {
            const lfNeedle = oldString.replace(/\r\n/g, "\n");
            const lfCount = original.split(lfNeedle).length - 1;
            if (lfCount > 0) {
                needle = lfNeedle;
                replacement = newString.replace(/\r\n/g, "\n");
                count = lfCount;
            }
        }
        let fuzzy = false;
        if (count === 0) {
            const loose = findLooseMatch(original, oldString, newString);
            if (loose === "ambiguous") {
                return errorResult(`oldString matches multiple places in ${shown} after normalizing whitespace. Add more surrounding context or pass replaceAll=true.`);
            }
            if (loose) {
                needle = loose.text;
                replacement = loose.replacement;
                count = original.split(needle).length - 1;
                fuzzy = true;
            }
        }
        if (count === 0) {
            return errorResult(`oldString was not found in ${shown}. Read the file again and copy the exact text, including indentation.`);
        }
        if (count > 1 && !replaceAll) {
            return errorResult(`oldString matches ${count} places in ${shown}. Add more surrounding context or pass replaceAll=true.`);
        }
        const updated = replaceAll
            ? original.split(needle).join(replacement)
            // Use a function replacement so `$&`, `$1`, `$$` in model-provided text
            // are inserted literally instead of being treated as replacement patterns.
            : original.replace(needle, () => replacement);
        try {
            await fsp.writeFile(abs, updated, "utf8");
        }
        catch (error) {
            return errorResult(`could not write ${shown}: ${error.message}`);
        }
        const diff = diffLines(original, updated);
        return {
            content: `Edited ${shown} (${count} replacement${count === 1 ? "" : "s"}${fuzzy ? ", whitespace-normalized match" : ""}).`,
            display: diff,
        };
    },
};
export const listTool = {
    name: "list",
    description: "List entries in a directory. Directories are shown with a trailing slash. Defaults to the project root.",
    parameters: schema({
        path: stringProp("Directory path, relative to the project root or absolute. Defaults to the root."),
    }),
    summarize: (input) => String(input.path ?? "."),
    async execute(input, ctx) {
        const inputPath = optionalString(input, "path") || ".";
        const abs = resolvePath(ctx.cwd, inputPath);
        const shown = displayPath(ctx.cwd, abs);
        let entries;
        try {
            entries = await fsp.readdir(abs, { withFileTypes: true });
        }
        catch (error) {
            return errorResult(`could not list ${shown}: ${error.message}`);
        }
        if (entries.length === 0)
            return { content: `Directory: ${shown} (empty)` };
        const sorted = entries.sort((a, b) => {
            if (a.isDirectory() !== b.isDirectory())
                return a.isDirectory() ? -1 : 1;
            return a.name.localeCompare(b.name);
        });
        const max = 500;
        const lines = sorted.slice(0, max).map((entry) => {
            if (entry.isDirectory())
                return `${entry.name}/`;
            if (entry.isSymbolicLink())
                return `${entry.name}@`;
            try {
                const stat = fs.statSync(path.join(abs, entry.name));
                return `${entry.name} (${formatBytes(stat.size)})`;
            }
            catch {
                return entry.name;
            }
        });
        const suffix = sorted.length > max ? `\n… ${sorted.length - max} more entries` : "";
        return {
            content: `Directory: ${shown} (${entries.length} entries)\n${lines.join("\n")}${suffix}`,
            display: lines.slice(0, 20).join("\n") + (lines.length > 20 ? `\n… ${lines.length - 20} more` : ""),
        };
    },
};
export const globTool = {
    name: "glob",
    description: "Find files by glob pattern. Supports **, * and ?. node_modules and .git are skipped unless the pattern names them. Returns relative paths sorted alphabetically.",
    parameters: schema({
        pattern: stringProp("Glob pattern, e.g. 'src/**/*.ts'."),
        path: stringProp("Directory to search in. Defaults to the project root."),
    }, ["pattern"]),
    summarize: (input) => String(input.pattern ?? ""),
    async execute(input, ctx) {
        const pattern = requireString(input, "pattern");
        const rootInput = optionalString(input, "path") || ".";
        const root = resolvePath(ctx.cwd, rootInput);
        try {
            if (!(await fsp.stat(root)).isDirectory())
                return errorResult(`${rootInput} is not a directory.`);
        }
        catch {
            return errorResult(`directory not found: ${rootInput}`);
        }
        const mentionsIgnored = /node_modules|\.git/.test(pattern);
        const exclude = mentionsIgnored
            ? undefined
            : (candidate) => candidate.split(/[\\/]/).some((part) => part === "node_modules" || part === ".git");
        const matches = [];
        try {
            const iterator = fsp.glob(pattern, { cwd: root, exclude });
            for await (const match of iterator) {
                const abs = path.isAbsolute(match) ? match : path.resolve(root, match);
                const relative = path.relative(root, abs).split(path.sep).join("/");
                if (!mentionsIgnored &&
                    relative.split("/").some((part) => part === "node_modules" || part === ".git")) {
                    continue;
                }
                let isFile = true;
                try {
                    isFile = (await fsp.lstat(abs)).isFile();
                }
                catch {
                    isFile = false;
                }
                if (!isFile)
                    continue;
                matches.push(displayPath(ctx.cwd, abs).split(path.sep).join("/"));
                if (matches.length >= 500)
                    break;
            }
        }
        catch (error) {
            return errorResult(`glob failed: ${error.message}`);
        }
        if (matches.length === 0) {
            return { content: `No files matched "${pattern}" in ${displayPath(ctx.cwd, root)}.` };
        }
        matches.sort();
        return {
            content: `${matches.length >= 500 ? "First 500" : matches.length} file(s) matching "${pattern}":\n${matches.join("\n")}`,
            display: matches.slice(0, 30).join("\n") + (matches.length > 30 ? `\n… ${matches.length - 30} more` : ""),
        };
    },
};
