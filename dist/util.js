import os from "node:os";
import path from "node:path";
export function expandHome(input) {
    if (input === "~")
        return os.homedir();
    if (input.startsWith("~/") || input.startsWith("~\\")) {
        return path.join(os.homedir(), input.slice(2));
    }
    return input;
}
export function resolvePath(cwd, input) {
    return path.resolve(cwd, expandHome(input));
}
export function displayPath(cwd, absolute) {
    const rel = path.relative(cwd, absolute);
    if (rel === "")
        return ".";
    if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
        return rel;
    }
    return absolute;
}
export function isInside(cwd, absolute) {
    const rel = path.relative(cwd, absolute);
    return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}
export function formatBytes(bytes) {
    if (bytes < 1024)
        return `${bytes} B`;
    if (bytes < 1024 * 1024)
        return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
export function formatDuration(ms) {
    if (ms < 1000)
        return `${Math.max(0, Math.round(ms))}ms`;
    if (ms < 60_000)
        return `${(ms / 1000).toFixed(1)}s`;
    const minutes = Math.floor(ms / 60_000);
    const seconds = Math.round((ms % 60_000) / 1000);
    return `${minutes}m ${seconds}s`;
}
const ANSI_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
export function stripAnsi(text) {
    return text.replace(ANSI_RE, "");
}
export function sanitizeTerminalText(text) {
    return stripAnsi(text.replace(/\r\n?/g, "\n")).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
}
export function truncate(text, max) {
    if (text.length <= max)
        return text;
    return `${text.slice(0, Math.max(0, max - 24))}\n… [truncated ${text.length - max} chars]`;
}
export function truncateMiddle(text, max) {
    if (text.length <= max)
        return text;
    const head = Math.floor(max * 0.7);
    const tail = Math.max(0, max - head - 80);
    return (text.slice(0, head) +
        `\n… [truncated ${text.length - head - tail} chars] …\n` +
        text.slice(text.length - tail));
}
export function singleLine(text, max = 120) {
    const clean = text.replace(/\s+/g, " ").trim();
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}
export function isBinary(buf) {
    const end = Math.min(buf.length, 8000);
    for (let i = 0; i < end; i++) {
        if (buf[i] === 0)
            return true;
    }
    return false;
}
export function escapeRegExp(text) {
    return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
export function maskSecret(secret) {
    if (!secret)
        return "(not set)";
    if (secret.length <= 8)
        return "•".repeat(secret.length);
    return `${secret.slice(0, 4)}${"•".repeat(Math.min(16, secret.length - 8))}${secret.slice(-4)}`;
}
export function shellQuote(value) {
    if (process.platform === "win32") {
        return /^[A-Za-z0-9_./:\\-]+$/.test(value) ? value : `"${value.replace(/"/g, '\\"')}"`;
    }
    if (/^[A-Za-z0-9_./:@%+,-]+$/.test(value))
        return value;
    return `'${value.replace(/'/g, `'\\''`)}'`;
}
export function plural(count, one, many = `${one}s`) {
    return `${count} ${count === 1 ? one : many}`;
}
export function estimateTokens(text) {
    return Math.ceil(text.length / 4);
}
export function formatTokens(count) {
    if (!Number.isFinite(count) || count <= 0)
        return "0";
    if (count >= 1_000_000)
        return `${(count / 1_000_000).toFixed(1)}M`;
    if (count >= 1_000)
        return `${(count / 1_000).toFixed(1)}k`;
    return String(Math.round(count));
}
