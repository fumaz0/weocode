export class ProviderError extends Error {
    status;
    hint;
    constructor(message, opts) {
        super(message);
        this.name = "ProviderError";
        this.status = opts?.status;
        this.hint = opts?.hint;
    }
}
export function parseToolArguments(call) {
    const base = {
        id: call.id,
        name: call.name,
        input: {},
        rawArguments: call.rawArguments,
    };
    const trimmed = call.rawArguments.trim();
    if (!trimmed)
        return base;
    try {
        const parsed = JSON.parse(trimmed);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            base.input = parsed;
        }
        else {
            base.parseError = "Tool arguments must be a JSON object.";
        }
    }
    catch (error) {
        base.parseError = `Invalid JSON in tool arguments: ${error.message}`;
    }
    return base;
}
