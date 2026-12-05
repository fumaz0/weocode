import { ProviderError, parseToolArguments } from "./types.js";
import { describeNetworkError, httpFetch } from "../http.js";
function endpoint(baseURL) {
    const base = baseURL.replace(/\/+$/, "");
    if (base.endsWith("/messages"))
        return base;
    if (base.endsWith("/v1"))
        return `${base}/messages`;
    return `${base}/v1/messages`;
}
function toAnthropicMessages(messages) {
    const out = [];
    const push = (role, blocks) => {
        if (blocks.length === 0)
            return;
        const last = out[out.length - 1];
        if (last && last.role === role) {
            last.content.push(...blocks);
        }
        else {
            out.push({ role, content: blocks });
        }
    };
    for (let i = 0; i < messages.length; i++) {
        const message = messages[i];
        if (message.role === "system")
            continue;
        if (message.role === "user") {
            push("user", [{ type: "text", text: message.content }]);
        }
        else if (message.role === "assistant") {
            const blocks = [];
            if (message.content.trim())
                blocks.push({ type: "text", text: message.content });
            for (const call of message.toolCalls) {
                blocks.push({
                    type: "tool_use",
                    id: call.id,
                    name: call.name,
                    input: call.input ?? {},
                });
            }
            push("assistant", blocks);
        }
        else {
            const blocks = [];
            let j = i;
            while (j < messages.length && messages[j].role === "tool") {
                const toolMessage = messages[j];
                blocks.push({
                    type: "tool_result",
                    tool_use_id: toolMessage.toolCallId,
                    content: toolMessage.content || "(no output)",
                    ...(toolMessage.isError ? { is_error: true } : {}),
                });
                j++;
            }
            i = j - 1;
            push("user", blocks);
        }
    }
    return out;
}
function errorHint(status, detail) {
    if (status === 401 || status === 403)
        return "Check your API key. Run `weocode setup` to update it.";
    if (status === 402) {
        return "The provider reports insufficient balance or requires payment. Add credit, or switch provider with `weocode setup`.";
    }
    if (status === 404)
        return "Model or endpoint not found. Check the model name in `weocode setup`.";
    if (status === 429)
        return "Rate limit or quota exceeded. Try again shortly.";
    if (status === 529 || status >= 500)
        return "Anthropic is overloaded or unavailable. Try again.";
    if (/context|too many tokens/i.test(detail)) {
        return "The conversation exceeds the model's context window. Try /clear.";
    }
    return "";
}
export async function streamAnthropic(opts, handlers) {
    const url = endpoint(opts.baseURL);
    const body = {
        model: opts.model,
        max_tokens: opts.maxTokens || 8192,
        system: opts.system,
        messages: toAnthropicMessages(opts.messages),
        stream: true,
    };
    if (opts.tools.length > 0) {
        body.tools = opts.tools.map((tool) => ({
            name: tool.name,
            description: tool.description,
            input_schema: tool.parameters,
        }));
    }
    const headers = {
        "content-type": "application/json",
        accept: "text/event-stream",
        "anthropic-version": "2023-06-01",
    };
    if (opts.apiKey)
        headers["x-api-key"] = opts.apiKey;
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
        const raw = await response.text().catch(() => "");
        let detail = raw;
        try {
            const parsed = JSON.parse(raw);
            detail = parsed.error?.message || raw;
        }
        catch {
            // keep raw
        }
        throw new ProviderError(`Anthropic returned HTTP ${response.status}: ${detail.slice(0, 800) || response.statusText}`, { status: response.status, hint: errorHint(response.status, detail) });
    }
    const contentType = (response.headers.get("content-type") || "").toLowerCase();
    if (contentType.includes("application/json")) {
        const raw = await response.text().catch(() => "");
        let detail = "";
        try {
            const parsed = JSON.parse(raw);
            detail = parsed.error?.message || "";
        }
        catch {
            // ignore
        }
        throw new ProviderError(detail || "Anthropic returned JSON instead of an event stream.", {
            hint: "Check the base URL. It must point to an Anthropic-compatible Messages API.",
        });
    }
    if (!response.body)
        throw new ProviderError("Anthropic returned an empty response.");
    let text = "";
    let reasoning = "";
    let stopReason;
    let usage = {};
    const blocks = new Map();
    const finalized = [];
    const finalizedIds = new Set();
    const finalizeToolBlock = (index) => {
        const block = blocks.get(index);
        if (!block || block.type !== "tool" || !block.name)
            return;
        const id = block.id || `tool_${index}_${Date.now()}`;
        if (finalizedIds.has(id))
            return;
        finalizedIds.add(id);
        let rawArguments = block.value;
        if (!rawArguments.trim() &&
            block.initialInput &&
            typeof block.initialInput === "object" &&
            Object.keys(block.initialInput).length > 0) {
            rawArguments = JSON.stringify(block.initialInput);
        }
        finalized.push(parseToolArguments({
            id,
            name: block.name,
            rawArguments,
        }));
    };
    const handleData = (data) => {
        if (!data)
            return;
        let payload;
        try {
            payload = JSON.parse(data);
        }
        catch {
            return;
        }
        const type = payload.type;
        if (type === "error") {
            const error = payload.error;
            throw new ProviderError(error?.message || "Anthropic returned an error.");
        }
        if (type === "message_start") {
            const message = payload.message;
            if (message?.usage?.input_tokens)
                usage.inputTokens = message.usage.input_tokens;
            return;
        }
        if (type === "content_block_start") {
            const index = Number(payload.index ?? 0);
            const block = payload.content_block;
            if (!block)
                return;
            if (block.type === "text") {
                blocks.set(index, { type: "text", value: block.text ?? "" });
                if (block.text) {
                    text += block.text;
                    handlers.onText(block.text);
                }
            }
            else if (block.type === "thinking") {
                blocks.set(index, { type: "thinking", value: block.thinking ?? "" });
            }
            else if (block.type === "tool_use") {
                blocks.set(index, {
                    type: "tool",
                    value: "",
                    id: block.id || `tool_${index}_${Date.now()}`,
                    name: block.name || "",
                    initialInput: block.input,
                });
            }
            return;
        }
        if (type === "content_block_delta") {
            const index = Number(payload.index ?? 0);
            const delta = payload.delta;
            if (!delta)
                return;
            const block = blocks.get(index);
            if (delta.type === "text_delta" && typeof delta.text === "string") {
                text += delta.text;
                if (block)
                    block.value += delta.text;
                handlers.onText(delta.text);
            }
            else if (delta.type === "thinking_delta" && typeof delta.thinking === "string") {
                reasoning += delta.thinking;
                if (block)
                    block.value += delta.thinking;
                handlers.onReasoning?.(delta.thinking);
            }
            else if (delta.type === "input_json_delta" && typeof delta.partial_json === "string") {
                if (block && block.type === "tool") {
                    block.value += delta.partial_json;
                    if (block.name)
                        handlers.onToolCallDelta?.(block.id || "", block.name, delta.partial_json);
                }
            }
            return;
        }
        if (type === "content_block_stop") {
            const index = Number(payload.index ?? 0);
            finalizeToolBlock(index);
            return;
        }
        if (type === "message_delta") {
            const delta = payload.delta;
            if (delta?.stop_reason)
                stopReason = delta.stop_reason;
            const rawUsage = payload.usage;
            if (rawUsage?.output_tokens)
                usage.outputTokens = rawUsage.output_tokens;
        }
    };
    let buffer = "";
    let dataLines = [];
    const flush = () => {
        if (dataLines.length === 0)
            return;
        const data = dataLines.join("\n");
        dataLines = [];
        handleData(data);
    };
    const handleLine = (line) => {
        const clean = line.replace(/\r$/, "");
        if (clean === "") {
            flush();
            return;
        }
        if (clean.startsWith(":"))
            return;
        if (clean.startsWith("data:"))
            dataLines.push(clean.slice(5).replace(/^ /, ""));
        // "event:" lines are redundant; the JSON payload carries the type.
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
        }
        buffer += decoder.decode();
        if (buffer)
            handleLine(buffer);
        flush();
        for (const index of blocks.keys())
            finalizeToolBlock(index);
    }
    catch (error) {
        if (opts.signal.aborted)
            throw error;
        if (error instanceof ProviderError)
            throw error;
        throw new ProviderError(`Lost connection to Anthropic: ${error.message}`, {
            hint: "Try again. If it keeps happening, check your network or proxy.",
        });
    }
    return { text, reasoning: reasoning || undefined, toolCalls: finalized, stopReason, usage };
}
