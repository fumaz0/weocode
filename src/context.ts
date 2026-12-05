import type { ChatMessage } from "./providers/types.js";
import { estimateTokens, singleLine } from "./util.js";

const DEFAULT_KEEP = 12;
const SUMMARY_CHAR_LIMIT = 6_000;

export interface CompactionResult {
  messages: ChatMessage[];
  beforeTokens: number;
  afterTokens: number;
  removed: number;
}

export function contextTokens(messages: ChatMessage[]): number {
  return messages.reduce((total, message) => total + estimateTokens(JSON.stringify(message)), 0);
}

function summarize(messages: ChatMessage[]): string {
  const lines: string[] = [];
  for (const message of messages) {
    if (message.role === "user") {
      lines.push(`- User: ${singleLine(message.content, 240)}`);
    } else if (message.role === "assistant") {
      const tools = message.toolCalls.map((call) => call.name).join(", ");
      const body = message.content.trim()
        ? singleLine(message.content, 240)
        : tools
          ? `called ${tools}`
          : "(no text)";
      lines.push(`- Assistant: ${body}`);
    } else if (message.role === "tool") {
      lines.push(
        `- ${message.name}${message.isError ? " (error)" : ""}: ${singleLine(message.content, 200)}`,
      );
    }
  }
  const text = lines.join("\n");
  return text.length > SUMMARY_CHAR_LIMIT
    ? `${text.slice(0, SUMMARY_CHAR_LIMIT)}\n… (summary truncated)`
    : text;
}

/**
 * Replaces older messages with a compact summary once the estimated context
 * exceeds the limit. The most recent messages are kept verbatim, and the cut
 * is moved back to a user message so tool calls are not orphaned.
 */
export function compactMessages(
  messages: ChatMessage[],
  options: { limitTokens: number; keep?: number },
): CompactionResult | null {
  const beforeTokens = contextTokens(messages);
  if (beforeTokens <= options.limitTokens) return null;

  const system = messages[0]?.role === "system" ? messages[0] : null;
  const keep = Math.max(4, options.keep ?? DEFAULT_KEEP);
  let cut = Math.max(1, messages.length - keep);
  while (cut > 1 && messages[cut]?.role !== "user") cut -= 1;
  if (cut <= 1) return null;

  const old = messages.slice(1, cut);
  const recent = messages.slice(cut);
  if (old.length === 0) return null;

  const summary = summarize(old);
  const summaryMessages: ChatMessage[] = [
    {
      role: "user",
      content: `Summary of earlier work (compacted to save context):\n\n${summary}`,
    },
    { role: "assistant", content: "Understood. I will continue from this summary.", toolCalls: [] },
  ];
  const next: ChatMessage[] = [
    system ?? { role: "system", content: "" },
    ...summaryMessages,
    ...recent,
  ];

  return {
    messages: next,
    beforeTokens,
    afterTokens: contextTokens(next),
    removed: old.length,
  };
}
