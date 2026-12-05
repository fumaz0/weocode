import { buildSystemPrompt } from "./prompt.js";
import { loadInstructions } from "./instructions.js";
import { streamChat } from "./providers/index.js";
import { ProviderError } from "./providers/types.js";
import { executeTool, getTool, toolDefinitions } from "./tools/index.js";
import { estimateTokens, truncateMiddle } from "./util.js";
function abortError() {
    const error = new Error("Operation aborted");
    error.name = "AbortError";
    return error;
}
function isAbort(error) {
    return error?.name === "AbortError";
}
export class Agent {
    cwd;
    active;
    maxSteps;
    onPermission;
    approvals = new Set();
    system;
    instructions = [];
    messages;
    constructor(options) {
        this.active = options.active;
        this.cwd = options.cwd;
        this.maxSteps = options.maxSteps ?? 80;
        this.onPermission = options.onPermission;
        this.system = buildSystemPrompt({ cwd: options.cwd, model: options.active.model });
        this.refreshSystem();
        this.messages = [{ role: "system", content: this.system }];
    }
    refreshSystem() {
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
    reset() {
        this.refreshSystem();
        this.messages = [{ role: "system", content: this.system }];
        this.approvals.clear();
    }
    setHistory(messages) {
        if (messages.length === 0) {
            this.reset();
            return;
        }
        this.messages = messages.map((message) => ({ ...message }));
        this.messages[0] = { role: "system", content: this.system };
    }
    setActive(active) {
        this.active = active;
        this.refreshSystem();
    }
    get activeConfig() {
        return this.active;
    }
    async run(userText, signal, onEvent) {
        this.refreshSystem();
        this.messages.push({ role: "user", content: userText });
        let steps = 0;
        let trimmed = false;
        try {
            for (;;) {
                if (signal.aborted)
                    throw abortError();
                if (steps >= this.maxSteps) {
                    onEvent({
                        type: "notice",
                        message: `Stopped after ${this.maxSteps} steps. Send another message to continue.`,
                    });
                    break;
                }
                steps++;
                onEvent({ type: "assistant_start" });
                const estimatedInput = estimateTokens(this.system + this.messages.map((message) => JSON.stringify(message)).join("\n"));
                const result = await streamChat(this.active, {
                    model: this.active.model,
                    system: this.system,
                    messages: this.messages,
                    tools: toolDefinitions(),
                    signal,
                }, {
                    onText: (delta) => onEvent({ type: "text_delta", delta }),
                    onReasoning: (delta) => onEvent({ type: "reasoning_delta", delta }),
                });
                if (signal.aborted)
                    throw abortError();
                const assistantMessage = {
                    role: "assistant",
                    content: result.text,
                    reasoning: result.reasoning,
                    toolCalls: result.toolCalls,
                };
                const estimatedOutput = estimateTokens(result.text +
                    (result.reasoning ?? "") +
                    result.toolCalls.map((call) => call.rawArguments ?? "").join(""));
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
                    if (signal.aborted)
                        throw abortError();
                    onEvent({ type: "tool_start", call });
                    const startedAt = Date.now();
                    let outcome;
                    const tool = getTool(call.name);
                    if (call.parseError) {
                        outcome = {
                            content: `Error: ${call.parseError} Call the tool again with valid JSON.`,
                            isError: true,
                        };
                    }
                    else if (!tool) {
                        outcome = {
                            content: `Error: unknown tool "${call.name}". Available tools: ${toolDefinitions()
                                .map((definition) => definition.name)
                                .join(", ")}.`,
                            isError: true,
                        };
                    }
                    else {
                        let permitted = true;
                        const request = tool.approval?.(call.input, { cwd: this.cwd, signal });
                        if (request && !this.approvals.has(request.key)) {
                            const decision = this.onPermission ? await this.onPermission(request) : "deny";
                            if (signal.aborted)
                                throw abortError();
                            if (decision === "deny") {
                                permitted = false;
                                outcome = {
                                    content: "Error: permission denied by the user. Do not retry the same action. Ask the user how to proceed.",
                                    isError: true,
                                };
                            }
                            else if (decision === "always") {
                                this.approvals.add(request.key);
                            }
                        }
                        if (permitted) {
                            outcome = await executeTool(call.name, call.input, { cwd: this.cwd, signal });
                        }
                        else {
                            outcome = outcome;
                        }
                    }
                    if (signal.aborted)
                        throw abortError();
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
        }
        catch (error) {
            this.repairToolCalls();
            if (isAbort(error) || signal.aborted) {
                onEvent({ type: "notice", message: "Interrupted. Your prompt and completed steps are kept." });
                return { status: "aborted", steps };
            }
            const providerError = error instanceof ProviderError ? error : undefined;
            onEvent({
                type: "error",
                message: error.message || String(error),
                hint: providerError?.hint,
            });
            return { status: "error", steps };
        }
    }
    repairToolCalls() {
        let assistantIndex = -1;
        for (let i = this.messages.length - 1; i >= 0; i--) {
            if (this.messages[i].role === "assistant") {
                assistantIndex = i;
                break;
            }
        }
        if (assistantIndex === -1)
            return;
        const assistant = this.messages[assistantIndex];
        const completed = new Set();
        for (let i = assistantIndex + 1; i < this.messages.length; i++) {
            const message = this.messages[i];
            if (message.role === "tool")
                completed.add(message.toolCallId);
        }
        for (const call of assistant.toolCalls) {
            if (completed.has(call.id))
                continue;
            this.messages.push({
                role: "tool",
                toolCallId: call.id,
                name: call.name,
                content: "Error: this tool call was interrupted before it finished.",
                isError: true,
            });
        }
    }
    messageSize() {
        let size = 0;
        for (const message of this.messages) {
            if (message.role === "system" || message.role === "user")
                size += message.content.length;
            else if (message.role === "assistant") {
                size += message.content.length + message.toolCalls.length * 200;
            }
            else {
                size += message.content.length;
            }
        }
        return size;
    }
    trimHistory() {
        const limit = 400_000;
        if (this.messageSize() <= limit)
            return false;
        let index = 1;
        let removed = false;
        while (this.messageSize() > limit && index < this.messages.length - 4) {
            let end = index + 1;
            while (end < this.messages.length && this.messages[end].role !== "user")
                end++;
            this.messages.splice(index, end - index);
            removed = true;
        }
        return removed;
    }
}
