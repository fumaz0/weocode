export interface ToolCall {
  id: string;
  name: string;
  input: Record<string, unknown>;
  rawArguments?: string;
  parseError?: string;
}

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
}

export type ChatMessage =
  | { role: "system"; content: string }
  | { role: "user"; content: string }
  | {
      role: "assistant";
      content: string;
      reasoning?: string;
      toolCalls: ToolCall[];
    }
  | {
      role: "tool";
      toolCallId: string;
      name: string;
      content: string;
      isError?: boolean;
    };

export interface JsonSchema {
  type: "object";
  properties: Record<string, unknown>;
  required?: string[];
  additionalProperties?: boolean;
}

export interface ToolDefinition {
  name: string;
  description: string;
  parameters: JsonSchema;
}

export interface StreamOptions {
  model: string;
  system: string;
  messages: ChatMessage[];
  tools: ToolDefinition[];
  signal: AbortSignal;
  maxTokens?: number;
}

export interface StreamHandlers {
  onText: (delta: string) => void;
  onReasoning?: (delta: string) => void;
  onToolCallDelta?: (id: string, name: string, delta: string) => void;
}

export interface StreamResult {
  text: string;
  reasoning?: string;
  toolCalls: ToolCall[];
  stopReason?: string;
  usage?: Usage;
}

export class ProviderError extends Error {
  status?: number;
  hint?: string;
  constructor(message: string, opts?: { status?: number; hint?: string }) {
    super(message);
    this.name = "ProviderError";
    this.status = opts?.status;
    this.hint = opts?.hint;
  }
}

export function parseToolArguments(call: {
  id: string;
  name: string;
  rawArguments: string;
}): ToolCall {
  const base: ToolCall = {
    id: call.id,
    name: call.name,
    input: {},
    rawArguments: call.rawArguments,
  };
  const trimmed = call.rawArguments.trim();
  if (!trimmed) return base;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      base.input = parsed as Record<string, unknown>;
    } else {
      base.parseError = "Tool arguments must be a JSON object.";
    }
  } catch (error) {
    base.parseError = `Invalid JSON in tool arguments: ${(error as Error).message}`;
  }
  return base;
}
