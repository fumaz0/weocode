import type { ToolCall } from "../providers/types.js";

export type ChatItem =
  | {
      id: number;
      kind: "home";
      version: string;
      cwd: string;
      provider: string;
      model: string;
      width: number;
    }
  | { id: number; kind: "user"; text: string }
  | { id: number; kind: "assistant"; text: string }
  | {
      id: number;
      kind: "tool";
      name: string;
      title: string;
      output?: string;
      isError: boolean;
      durationMs: number;
    }
  | { id: number; kind: "notice"; text: string }
  | { id: number; kind: "error"; message: string; hint?: string }
  | { id: number; kind: "info"; text: string };

export interface LiveState {
  text: string;
  reasoning: string;
  tool: { call: ToolCall; startedAt: number } | null;
}
