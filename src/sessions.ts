import fs from "node:fs";
import path from "node:path";
import { getConfigDir } from "./config.js";
import type { ChatMessage, Usage } from "./providers/types.js";
import type { ChatItem } from "./tui/types.js";

export type StoredItem = Exclude<ChatItem, { kind: "home" }>;

export interface SessionSummary {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  providerId: string;
  model: string;
  cwd: string;
  messageCount: number;
  usage?: Usage;
  pinned?: boolean;
}

export interface StoredSession extends SessionSummary {
  version: 1;
  messages: ChatMessage[];
  items: StoredItem[];
}

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

export function getSessionsDir(): string {
  return path.join(getConfigDir(), "sessions");
}

export function newSessionId(): string {
  const stamp = Date.now().toString(36);
  const random = Math.random().toString(36).slice(2, 8);
  return `ses_${stamp}_${random}`;
}

export function deriveTitle(text: string): string {
  const firstLine =
    text
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? "";
  const clean = firstLine.replace(/^[#>\-*\s]+/, "").replace(/\s+/g, " ").trim();
  if (!clean) return "New session";
  return clean.length > 60 ? `${clean.slice(0, 57)}…` : clean;
}

function sessionFile(id: string): string {
  return path.join(getSessionsDir(), `${id}.json`);
}

function isSummary(value: unknown): value is SessionSummary {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return (
    typeof record.id === "string" &&
    typeof record.title === "string" &&
    typeof record.createdAt === "string" &&
    typeof record.updatedAt === "string"
  );
}

export function listSessions(): SessionSummary[] {
  const dir = getSessionsDir();
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return [];
  }

  const sessions: SessionSummary[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".json")) continue;
    const id = entry.slice(0, -5);
    if (!ID_PATTERN.test(id)) continue;
    const summary = readSummary(path.join(dir, entry));
    if (summary) sessions.push(summary);
  }

  return sessions.sort(
    (a, b) =>
      Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) ||
      b.updatedAt.localeCompare(a.updatedAt),
  );
}

function readSummary(file: string): SessionSummary | null {
  try {
    const raw = fs.readFileSync(file, "utf8");
    const data = JSON.parse(raw) as unknown;
    if (!isSummary(data)) return null;
    const record = data as unknown as Record<string, unknown>;
    const usageRecord =
      typeof record.usage === "object" && record.usage !== null
        ? (record.usage as Record<string, unknown>)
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
      pinned: record.pinned === true,
      usage:
        usageRecord &&
        (typeof usageRecord.inputTokens === "number" ||
          typeof usageRecord.outputTokens === "number")
          ? {
              inputTokens:
                typeof usageRecord.inputTokens === "number" ? usageRecord.inputTokens : undefined,
              outputTokens:
                typeof usageRecord.outputTokens === "number" ? usageRecord.outputTokens : undefined,
            }
          : undefined,
    };
  } catch {
    return null;
  }
}

export function loadSession(id: string): StoredSession | null {
  if (!ID_PATTERN.test(id)) return null;
  try {
    const raw = fs.readFileSync(sessionFile(id), "utf8");
    const data = JSON.parse(raw) as StoredSession;
    if (!isSummary(data)) return null;
    if (!Array.isArray(data.messages) || !Array.isArray(data.items)) return null;
    return data;
  } catch {
    return null;
  }
}

export function saveSession(session: StoredSession): void {
  if (!ID_PATTERN.test(session.id)) throw new Error(`Invalid session id: ${session.id}`);
  const dir = getSessionsDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = sessionFile(session.id);
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(session), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

export function deleteSession(id: string): boolean {
  if (!ID_PATTERN.test(id)) return false;
  try {
    fs.unlinkSync(sessionFile(id));
    return true;
  } catch {
    return false;
  }
}

export function toggleSessionPin(id: string): boolean | null {
  const session = loadSession(id);
  if (!session) return null;
  session.pinned = !session.pinned;
  try {
    saveSession(session);
    return session.pinned;
  } catch {
    return null;
  }
}

export function exportSession(id: string, file: string): StoredSession | null {
  const session = loadSession(id);
  if (!session) return null;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(session, null, 2)}\n`, { mode: 0o600 });
  return session;
}

export function importSession(file: string): StoredSession {
  const raw = fs.readFileSync(file, "utf8");
  const data = JSON.parse(raw) as StoredSession;
  if (!isSummary(data) || !Array.isArray(data.messages) || !Array.isArray(data.items)) {
    throw new Error("The file is not a weocode session export.");
  }
  let id = ID_PATTERN.test(data.id) ? data.id : newSessionId();
  if (loadSession(id)) id = newSessionId();
  const now = new Date().toISOString();
  const session: StoredSession = {
    ...data,
    version: 1,
    id,
    createdAt: data.createdAt || now,
    updatedAt: now,
  };
  saveSession(session);
  return session;
}
