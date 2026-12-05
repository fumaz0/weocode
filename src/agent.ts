import type { ActiveConfig } from "./config.js";
import { buildSystemPrompt } from "./prompt.js";
import { loadInstructions, type InstructionFile } from "./instructions.js";
import { streamChat } from "./providers/index.js";
import type { ChatMessage, ToolCall, Usage } from "./providers/types.js";
import { ProviderError } from "./providers/types.js";
import { executeTool, getTool, toolDefinitions } from "./tools/index.js";
import type { PermissionRequest } from "./tools/types.js";
import type { ToolResult } from "./tools/types.js";
import { estimateTokens, truncateMiddle } from "./util.js";

export type PermissionDecision = "once" | "always" | "deny";
export type PermissionHandler = (request: PermissionRequest) => Promise<PermissionDecision>;

export type AgentEvent =
  | { type: "assistant_start" }
  | { type: "text_delta"; delta: string }
  | { type: "reasoning_delta"; delta: string }
  | {
      type: "assistant_done";
      text: string;
      reasoning?: string;
      toolCalls: ToolCall[];
      usage?: Usage;
    }
  | { type: "tool_start"; call: ToolCall }
  | {
      type: "tool_end";
      call: ToolCall;
      content: string;
      display?: string;
      isError: boolean;
      durationMs: number;
    }
  | { type: "notice"; message: string }
  | { type: "error"; message: string; hint?: string }
  | { type: "done"; steps: number };

export interface AgentOptions {
  active: ActiveConfig;
  cwd: string;
  maxSteps?: number;
  onPermission?: PermissionHandler;
}

export interface RunOutcome {
  status: "ok" | "aborted" | "error";
  steps: number;
}

function abortError(): Error {
  const error = new Error("Operation aborted");
  error.name = "AbortError";
  return error;
}

function isAbort(error: unknown): boolean {
  return (error as Error)?.name === "AbortError";
}

export class Agent {
  readonly cwd: string;
  private active: ActiveConfig;
  private maxSteps: number;
  private onPermission?: PermissionHandler;
  private approvals = new Set<string>();
  private system: string;
  private instructions: InstructionFile[] = [];
  messages: ChatMessage[];

  constructor(options: AgentOptions) {
    this.active = options.active;
    this.cwd = options.cwd;
    this.maxSteps = options.maxSteps ?? 80;
    this.onPermission = options.onPermission;
    this.system = buildSystemPrompt({ cwd: options.cwd, model: options.active.model });
    this.refreshSystem();
    this.messages = [{ role: "system", content: this.system }];
  }

  private refreshSystem(): void {
    this.instructions = loadInstructions(this.cwd);
    this.system = buildSystemPrompt({
      cwd: this.cwd,
      model: this.active.model,
      instructions: this.instructions,
    });
    if (this.messages?.[0]?.role === "system") {
      this.messages[0] = { role: "system", content: this.system };
    }
  }

  reset(): void {
    this.refreshSystem();
    this.messages = [{ role: "system", content: this.system }];
    this.approvals.clear();
  }

  setHistory(messages: ChatMessage[]): void {
    if (messages.length === 0) {
      this.reset();
      return;
    }
    this.messages = messages.map((message) => ({ ...message }));
    this.messages[0] = { role: "system", content: this.system };
  }

  setActive(active: ActiveConfig): void {
    this.active = active;
    this.refreshSystem();
  }

  get activeConfig(): ActiveConfig {
    return this.active;
  }

  async run(
    userText: string,
    signal: AbortSignal,
    onEvent: (event: AgentEvent) => void,
  ): Promise<RunOutcome> {
    this.refreshSystem();
    this.messages.push({ role: "user", content: userText });
    let steps = 0;
    let trimmed = false;

    try {
      for (;;) {
        if (signal.aborted) throw abortError();
        if (steps >= this.maxSteps) {
          onEvent({
            type: "notice",
            message: `Stopped after ${this.maxSteps} steps. Send another message to continue.`,
          });
          break;
        }
        steps++;
        onEvent({ type: "assistant_start" });

        const estimatedInput = estimateTokens(
          this.system + this.messages.map((message) => JSON.stringify(message)).join("\n"),
        );
        const result = await streamChat(
          this.active,
          {
            model: this.active.model,
            system: this.system,
            messages: this.messages,
            tools: toolDefinitions(),
            signal,
          },
          {
            onText: (delta) => onEvent({ type: "text_delta", delta }),
            onReasoning: (delta) => onEvent({ type: "reasoning_delta", delta }),
          },
        );

        if (signal.aborted) throw abortError();

        const assistantMessage: ChatMessage = {
          role: "assistant",
          content: result.text,
          reasoning: result.reasoning,
          toolCalls: result.toolCalls,
        };
        const estimatedOutput = estimateTokens(
          result.text +
            (result.reasoning ?? "") +
            result.toolCalls.map((call) => call.rawArguments ?? "").join(""),
        );
        const usage = {
          inputTokens: result.usage?.inputTokens ?? estimatedInput,
          outputTokens: result.usage?.outputTokens ?? estimatedOutput,
        };
        this.messages.push(assistantMessage);
        onEvent({
          type: "assistant_done",
          text: result.text,
          reasoning: result.reasoning,
          toolCalls: result.toolCalls,
          usage,
        });

        if (result.stopReason === "length" || result.stopReason === "max_tokens") {
          onEvent({
            type: "notice",
            message: "The model hit its output limit; the response may be incomplete.",
          });
        }

        if (result.toolCalls.length === 0) {
          if (!result.text.trim()) {
            onEvent({ type: "notice", message: "The model returned an empty response." });
          }
          break;
        }

        for (const call of result.toolCalls) {
          if (signal.aborted) throw abortError();
          onEvent({ type: "tool_start", call });
          const startedAt = Date.now();
          let outcome: ToolResult;

          const tool = getTool(call.name);
          if (call.parseError) {
            outcome = {
              content: `Error: ${call.parseError} Call the tool again with valid JSON.`,
              isError: true,
            };
          } else if (!tool) {
            outcome = {
              content: `Error: unknown tool "${call.name}". Available tools: ${toolDefinitions()
                .map((definition) => definition.name)
                .join(", ")}.`,
              isError: true,
            };
          } else {
            let permitted = true;
            const request = tool.approval?.(call.input, { cwd: this.cwd, signal });
            if (request && !this.approvals.has(request.key)) {
              const decision = this.onPermission ? await this.onPermission(request) : "deny";
              if (signal.aborted) throw abortError();
              if (decision === "deny") {
                permitted = false;
                outcome = {
                  content:
                    "Error: permission denied by the user. Do not retry the same action. Ask the user how to proceed.",
                  isError: true,
                };
              } else if (decision === "always") {
                this.approvals.add(request.key);
              }
            }
            if (permitted) {
              outcome = await executeTool(call.name, call.input, { cwd: this.cwd, signal });
            } else {
              outcome = outcome!;
            }
          }

          if (signal.aborted) throw abortError();

          const durationMs = Date.now() - startedAt;
          this.messages.push({
            role: "tool",
            toolCallId: call.id,
            name: call.name,
            content: truncateMiddle(outcome.content, 60_000),
            isError: outcome.isError,
          });
          onEvent({
            type: "tool_end",
            call,
            content: outcome.content,
            display: outcome.display,
            isError: Boolean(outcome.isError),
            durationMs,
          });
        }

        if (this.messages.length > 8) {
          trimmed = this.trimHistory() || trimmed;
        }
      }

      if (trimmed) {
        onEvent({
          type: "notice",
          message: "Older conversation context was trimmed to stay within the model limit.",
        });
      }
      onEvent({ type: "done", steps });
      return { status: "ok", steps };
    } catch (error) {
      this.repairToolCalls();
      if (isAbort(error) || signal.aborted) {
        onEvent({ type: "notice", message: "Interrupted. Your prompt and completed steps are kept." });
        return { status: "aborted", steps };
      }
      const providerError = error instanceof ProviderError ? error : undefined;
      onEvent({
        type: "error",
        message: (error as Error).message || String(error),
        hint: providerError?.hint,
      });
      return { status: "error", steps };
    }
  }

  private repairToolCalls(): void {
    let assistantIndex = -1;
    for (let i = this.messages.length - 1; i >= 0; i--) {
      if (this.messages[i]!.role === "assistant") {
        assistantIndex = i;
        break;
      }
    }
    if (assistantIndex === -1) return;
    const assistant = this.messages[assistantIndex] as Extract<
      ChatMessage,
      { role: "assistant" }
    >;
    const completed = new Set<string>();
    for (let i = assistantIndex + 1; i < this.messages.length; i++) {
      const message = this.messages[i]!;
      if (message.role === "tool") completed.add(message.toolCallId);
    }
    for (const call of assistant.toolCalls) {
      if (completed.has(call.id)) continue;
      this.messages.push({
        role: "tool",
        toolCallId: call.id,
        name: call.name,
        content: "Error: this tool call was interrupted before it finished.",
        isError: true,
      });
    }
  }

  private messageSize(): number {
    let size = 0;
    for (const message of this.messages) {
      if (message.role === "system" || message.role === "user") size += message.content.length;
      else if (message.role === "assistant") {
        size += message.content.length + message.toolCalls.length * 200;
      } else {
        size += message.content.length;
      }
    }
    return size;
  }

  private trimHistory(): boolean {
    const limit = 400_000;
    if (this.messageSize() <= limit) return false;
    let index = 1;
    let removed = false;
    while (this.messageSize() > limit && index < this.messages.length - 4) {
      let end = index + 1;
      while (end < this.messages.length && this.messages[end]!.role !== "user") end++;
      this.messages.splice(index, end - index);
      removed = true;
    }
    return removed;
  }
}
