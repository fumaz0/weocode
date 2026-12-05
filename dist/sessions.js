import fs from "node:fs";
import path from "node:path";
import { getConfigDir } from "./config.js";
const ID_PATTERN = /^[A-Za-z0-9_-]+$/;
export function getSessionsDir() {
    return path.join(getConfigDir(), "sessions");
}
export function newSessionId() {
    const stamp = Date.now().toString(36);
    const random = Math.random().toString(36).slice(2, 8);
    return `ses_${stamp}_${random}`;
}
export function deriveTitle(text) {
    const firstLine = text
        .split("\n")
        .map((line) => line.trim())
        .find((line) => line.length > 0) ?? "";
    const clean = firstLine.replace(/^[#>\-*\s]+/, "").replace(/\s+/g, " ").trim();
    if (!clean)
        return "New session";
    return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}
function sessionFile(id) {
    return path.join(getSessionsDir(), `${id}.json`);
}
function isSummary(value) {
    if (typeof value !== "object" || value === null)
        return false;
    const record = value;
    return (typeof record.id === "string" &&
        typeof record.title === "string" &&
        typeof record.createdAt === "string" &&
        typeof record.updatedAt === "string");
}
export function listSessions() {
    const dir = getSessionsDir();
    let entries;
    try {
        entries = fs.readdirSync(dir);
    }
    catch {
        return [];
    }
    const sessions = [];
    for (const entry of entries) {
        if (!entry.endsWith(".json"))
            continue;
        const id = entry.slice(0, -5);
        if (!ID_PATTERN.test(id))
            continue;
        const summary = readSummary(path.join(dir, entry));
        if (summary)
            sessions.push(summary);
    }
    return sessions.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}
function readSummary(file) {
    try {
        const raw = fs.readFileSync(file, "utf8");
        const data = JSON.parse(raw);
        if (!isSummary(data))
            return null;
        const record = data;
        const usageRecord = typeof record.usage === "object" && record.usage !== null
            ? record.usage
            : undefined;
        return {
            id: data.id,
            title: data.title,
            createdAt: data.createdAt,
            updatedAt: data.updatedAt,
            providerId: typeof record.providerId === "string" ? record.providerId : "",
            model: typeof record.model === "string" ? record.model : "",
            cwd: typeof record.cwd === "string" ? record.cwd : "",
            messageCount: typeof record.messageCount === "number" ? record.messageCount : 0,
            usage: usageRecord &&
                (typeof usageRecord.inputTokens === "number" ||
                    typeof usageRecord.outputTokens === "number")
                ? {
                    inputTokens: typeof usageRecord.inputTokens === "number" ? usageRecord.inputTokens : undefined,
                    outputTokens: typeof usageRecord.outputTokens === "number" ? usageRecord.outputTokens : undefined,
                }
                : undefined,
        };
    }
    catch {
        return null;
    }
}
export function loadSession(id) {
    if (!ID_PATTERN.test(id))
        return null;
    try {
        const raw = fs.readFileSync(sessionFile(id), "utf8");
        const data = JSON.parse(raw);
        if (!isSummary(data))
            return null;
        if (!Array.isArray(data.messages) || !Array.isArray(data.items))
            return null;
        return data;
    }
    catch {
        return null;
    }
}
export function saveSession(session) {
    if (!ID_PATTERN.test(session.id))
        throw new Error(`Invalid session id: ${session.id}`);
    const dir = getSessionsDir();
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = sessionFile(session.id);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(session), { mode: 0o600 });
    fs.renameSync(tmp, file);
}
export function deleteSession(id) {
    if (!ID_PATTERN.test(id))
        return false;
    try {
        fs.unlinkSync(sessionFile(id));
        return true;
    }
    catch {
        return false;
    }
}
