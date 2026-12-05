import { ProviderError, parseToolArguments } from "./types.js";
import { describeNetworkError, httpFetch } from "../http.js";
function endpoint(baseURL) {
    const base = baseURL.replace(/\/+$/, "");
    if (base.endsWith("/chat/completions"))
        return base;
    return `${base}/chat/completions`;
}
function toOpenAIMessages(messages) {
    const out = [];
    for (const message of messages) {
        if (message.role === "system") {
            out.push({ role: "system", content: message.content });
        }
        else if (message.role === "user") {
            out.push({ role: "user", content: message.content });
        }
        else if (message.role === "assistant") {
            const entry = {
                role: "assistant",
                content: message.content || "",
            };
            if (message.toolCalls.length > 0) {
                entry.tool_calls = message.toolCalls.map((call) => ({
                    id: call.id,
                    type: "function",
                    function: {
                        name: call.name,
                        arguments: call.rawArguments ?? JSON.stringify(call.input ?? {}),
                    },
                }));
            }
            out.push(entry);
        }
        else {
            out.push({
                role: "tool",
                tool_call_id: message.toolCallId,
                content: message.content,
            });
        }
    }
    return out;
}
function extractText(value) {
    if (typeof value === "string")
        return value;
    if (Array.isArray(value)) {
        return value
            .map((part) => {
            if (typeof part === "string")
                return part;
            if (part && typeof part === "object" && "text" in part) {
                return String(part.text ?? "");
            }
            return "";
        })
            .join("");
    }
    return "";
}
function errorHint(status, detail) {
    if (status === 401 || status === 403) {
        return "Check your API key. Run `weocode setup` to update it.";
    }
    if (status === 402) {
        return "The provider reports insufficient balance or requires payment. Add credit, or switch provider with `weocode setup`.";
    }
    if (status === 404) {
        return "Endpoint or model not found. Check the model name and base URL in `weocode setup`.";
    }
    if (status === 429) {
        return "Rate limit or quota exceeded. Wait a moment or check your provider plan.";
    }
    if (status >= 500) {
        return "The provider had a server error. Try again.";
    }
    if (/context|token/i.test(detail)) {
        return "The conversation may exceed the model's context window. Try /clear to start a new session.";
    }
    return "";
}
export async function streamOpenAI(opts, handlers) {
    const url = endpoint(opts.baseURL);
    const body = {
        model: opts.model,
        messages: toOpenAIMessages(opts.messages),
        stream: true,
    };
    if (opts.tools.length > 0) {
        body.tools = opts.tools.map((tool) => ({
            type: "function",
            function: {
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
            },
        }));
        body.tool_choice = "auto";
    }
    if (opts.maxTokens)
        body.max_tokens = opts.maxTokens;
    const headers = {
        "content-type": "application/json",
        accept: "text/event-stream",
    };
    if (opts.apiKey)
        headers.authorization = `Bearer ${opts.apiKey}`;
    let response;
    try {
        response = await httpFetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(body),
            signal: opts.signal,
        });
    }
    catch (error) {
        if (opts.signal.aborted)
            throw error;
        throw new ProviderError(`Could not reach ${url}`, {
            hint: `Network error: ${describeNetworkError(error)}`,
        });
    }
    if (!response.ok) {
        const text = await response.text().catch(() => "");
        let detail = text;
        try {
            const parsed = JSON.parse(text);
            detail = parsed.error?.message || parsed.message || text;
        }
        catch {
            // keep raw text
        }
        throw new ProviderError(`Provider returned HTTP ${response.status}: ${detail.slice(0, 800) || response.statusText}`, { status: response.status, hint: errorHint(response.status, detail) });
    }
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/json")) {
        const raw = await response.text().catch(() => "");
        let detail = "";
        try {
            const parsed = JSON.parse(raw);
            detail = parsed.error?.message || parsed.message || "";
        }
        catch {
            // ignore
        }
        throw new ProviderError(detail || "Provider returned JSON instead of an event stream.", {
            hint: "Check the base URL. The endpoint must support streaming chat completions.",
        });
    }
    if (!response.body) {
        throw new ProviderError("Provider returned an empty response.");
    }
    let text = "";
    let reasoning = "";
    let stopReason;
    let usage;
    const toolCalls = new Map();
    let finished = false;
    const handleEventData = (data) => {
        if (!data || data === "[DONE]") {
            if (data === "[DONE]")
                finished = true;
            return;
        }
        let payload;
        try {
            payload = JSON.parse(data);
        }
        catch {
            return;
        }
        const error = payload.error;
        if (error) {
            throw new ProviderError(error.message || "Provider returned an error.", {
                hint: "Check your provider dashboard for details.",
            });
        }
        if (payload.usage && typeof payload.usage === "object") {
            const value = payload.usage;
            usage = {
                inputTokens: value.prompt_tokens ?? value.input_tokens,
                outputTokens: value.completion_tokens ?? value.output_tokens,
            };
        }
        const choices = payload.choices;
        const choice = choices?.[0];
        if (!choice)
            return;
        if (typeof choice.finish_reason === "string")
            stopReason = choice.finish_reason;
        const delta = choice.delta;
        if (!delta)
            return;
        const reasoningDelta = (typeof delta.reasoning_content === "string" && delta.reasoning_content) ||
            (typeof delta.reasoning === "string" && delta.reasoning) ||
            "";
        if (reasoningDelta) {
            reasoning += reasoningDelta;
            handlers.onReasoning?.(reasoningDelta);
        }
        const contentDelta = extractText(delta.content);
        if (contentDelta) {
            text += contentDelta;
            handlers.onText(contentDelta);
        }
        const rawToolCalls = delta.tool_calls;
        if (rawToolCalls) {
            for (const [position, partial] of rawToolCalls.entries()) {
                const index = typeof partial.index === "number" ? partial.index : position;
                let entry = toolCalls.get(index);
                if (!entry) {
                    entry = { id: "", name: "", args: "" };
                    toolCalls.set(index, entry);
                }
                if (partial.id)
                    entry.id = partial.id;
                if (partial.function?.name)
                    entry.name = partial.function.name;
                const argValue = partial.function?.arguments;
                const argDelta = typeof argValue === "string" ? argValue : argValue ? JSON.stringify(argValue) : "";
                if (argDelta) {
                    entry.args += argDelta;
                    if (entry.name)
                        handlers.onToolCallDelta?.(entry.id, entry.name, argDelta);
                }
            }
        }
    };
    let buffer = "";
    let eventData = [];
    const flushEvent = () => {
        if (eventData.length === 0)
            return;
        const data = eventData.join("\n");
        eventData = [];
        handleEventData(data);
    };
    const handleLine = (line) => {
        const clean = line.replace(/\r$/, "");
        if (clean === "") {
            flushEvent();
            return;
        }
        if (clean.startsWith(":"))
            return;
        if (clean.startsWith("data:")) {
            eventData.push(clean.slice(5).replace(/^ /, ""));
        }
    };
    const decoder = new TextDecoder();
    try {
        for await (const chunk of response.body) {
            buffer += decoder.decode(chunk, { stream: true });
            let index;
            while ((index = buffer.indexOf("\n")) >= 0) {
                const line = buffer.slice(0, index);
                buffer = buffer.slice(index + 1);
                handleLine(line);
            }
            if (finished)
                break;
        }
        buffer += decoder.decode();
        if (buffer)
            handleLine(buffer);
        flushEvent();
    }
    catch (error) {
        if (opts.signal.aborted)
            throw error;
        if (error instanceof ProviderError)
            throw error;
        throw new ProviderError(`Lost connection to provider: ${error.message}`, {
            hint: "Try again. If it keeps happening, check your network or proxy.",
        });
    }
    const calls = [];
    for (const [index, entry] of [...toolCalls.entries()].sort((a, b) => a[0] - b[0])) {
        if (!entry.name)
            continue;
        calls.push(parseToolArguments({
            id: entry.id || `call_${index}_${Date.now()}`,
            name: entry.name,
            rawArguments: entry.args,
        }));
    }
    return { text, reasoning: reasoning || undefined, toolCalls: calls, stopReason, usage };
}
