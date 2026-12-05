import { describeNetworkError, httpFetch } from "./http.js";
import { singleLine } from "./util.js";
export class ModelListError extends Error {
    status;
    hint;
    constructor(message, options = {}) {
        super(message);
        this.name = "ModelListError";
        this.status = options.status;
        this.hint = options.hint;
    }
}
/**
 * The models endpoint for a provider. OpenAI-compatible APIs expose
 * `<base>/models`; Anthropic exposes `<base>/v1/models`.
 */
export function modelsEndpoint(api, baseURL) {
    let base = baseURL.trim().replace(/\/+$/, "");
    if (/\/chat\/completions$/i.test(base)) {
        base = base.replace(/\/chat\/completions$/i, "");
    }
    if (/\/models$/i.test(base))
        return base;
    if (api === "anthropic") {
        if (/\/messages$/i.test(base))
            return base.replace(/\/messages$/i, "/models");
        if (/\/v1$/i.test(base))
            return `${base}/models`;
        return `${base}/v1/models`;
    }
    return `${base}/models`;
}
export async function fetchModels(options) {
    const { api, apiKey, providerId } = options;
    const baseURL = options.baseURL.trim();
    if (!baseURL)
        throw new ModelListError("No endpoint is configured.");
    const endpoint = modelsEndpoint(api, baseURL);
    const timeoutMs = options.timeoutMs ?? 30_000;
    const timeout = AbortSignal.timeout(timeoutMs);
    const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;
    const headers = { accept: "application/json" };
    if (api === "anthropic") {
        if (apiKey)
            headers["x-api-key"] = apiKey;
        headers["anthropic-version"] = "2023-06-01";
    }
    else if (apiKey) {
        headers.authorization = `Bearer ${apiKey}`;
    }
    const collected = [];
    let after;
    for (let page = 0; page < 5; page++) {
        let url = endpoint;
        if (api === "anthropic") {
            const query = new URLSearchParams({ limit: "1000" });
            if (after)
                query.set("after_id", after);
            url = `${endpoint}?${query.toString()}`;
        }
        let response;
        try {
            response = await httpFetch(url, { headers, signal });
        }
        catch (error) {
            if (options.signal?.aborted)
                throw error;
            if (timeout.aborted) {
                throw new ModelListError(`The request timed out after ${Math.round(timeoutMs / 1000)}s.`, {
                    hint: "Check the endpoint, or enter a model name manually.",
                });
            }
            throw new ModelListError(describeNetworkError(error), {
                hint: "Check your connection and endpoint. You can still enter a model name manually.",
            });
        }
        if (!response.ok) {
            const detail = await readErrorDetail(response);
            throw new ModelListError(`The endpoint returned HTTP ${response.status}${detail ? `: ${detail}` : ""}.`, { status: response.status, hint: statusHint(response.status) });
        }
        const raw = await response.text().catch(() => "");
        let payload;
        try {
            payload = JSON.parse(raw);
        }
        catch {
            throw new ModelListError("The endpoint returned a response that is not JSON.", {
                hint: "The base URL must point to an OpenAI-compatible or Anthropic API.",
            });
        }
        const pageModels = extractModels(payload, providerId);
        collected.push(...pageModels);
        if (api !== "anthropic" || !isRecord(payload) || payload.has_more !== true)
            break;
        const lastId = typeof payload.last_id === "string" ? payload.last_id : undefined;
        if (!lastId || pageModels.length === 0)
            break;
        after = lastId;
    }
    return dedupe(collected).slice(0, 2000);
}
function extractModels(payload, providerId) {
    let entries = [];
    if (Array.isArray(payload)) {
        entries = payload;
    }
    else if (isRecord(payload)) {
        if (Array.isArray(payload.data))
            entries = payload.data;
        else if (Array.isArray(payload.models))
            entries = payload.models;
    }
    const models = [];
    for (const entry of entries) {
        if (typeof entry === "string") {
            const id = normalizeId(entry, providerId);
            if (id)
                models.push({ id });
            continue;
        }
        if (!isRecord(entry))
            continue;
        const rawId = typeof entry.id === "string"
            ? entry.id
            : typeof entry.model === "string"
                ? entry.model
                : typeof entry.slug === "string"
                    ? entry.slug
                    : typeof entry.name === "string"
                        ? entry.name
                        : "";
        const id = normalizeId(rawId, providerId);
        if (!id)
            continue;
        const display = typeof entry.display_name === "string"
            ? entry.display_name
            : typeof entry.name === "string" && entry.name !== id
                ? entry.name
                : undefined;
        const context = typeof entry.context_window === "number"
            ? entry.context_window
            : typeof entry.context_length === "number"
                ? entry.context_length
                : typeof entry.max_context_length === "number"
                    ? entry.max_context_length
                    : undefined;
        models.push({
            id,
            ...(display ? { name: display } : {}),
            ...(context && context > 0 ? { contextWindow: context } : {}),
        });
    }
    return models;
}
function normalizeId(value, providerId) {
    const id = value.trim();
    if (!id)
        return "";
    // Google's OpenAI-compatible endpoint reports "models/gemini-…", but the
    // chat endpoint expects "gemini-…".
    if (providerId === "google" || providerId === "gemini")
        return id.replace(/^models\//, "");
    return id;
}
function dedupe(models) {
    const seen = new Set();
    const result = [];
    for (const model of models) {
        if (seen.has(model.id))
            continue;
        seen.add(model.id);
        result.push(model);
    }
    return result;
}
async function readErrorDetail(response) {
    const raw = await response.text().catch(() => "");
    if (!raw)
        return "";
    try {
        const parsed = JSON.parse(raw);
        if (isRecord(parsed)) {
            if (isRecord(parsed.error) && typeof parsed.error.message === "string") {
                return singleLine(parsed.error.message, 300);
            }
            if (typeof parsed.message === "string")
                return singleLine(parsed.message, 300);
            if (typeof parsed.error === "string")
                return singleLine(parsed.error, 300);
        }
    }
    catch {
        // Fall back to the raw body.
    }
    return singleLine(raw, 300);
}
function statusHint(status) {
    if (status === 401)
        return "The API key was rejected. Check it or run `weocode setup`.";
    if (status === 403)
        return "The provider refused access to the model list.";
    if (status === 404) {
        return "This endpoint does not expose a model list. Enter the model name manually.";
    }
    if (status === 429)
        return "Rate limited by the provider. Try again in a moment.";
    if (status >= 500)
        return "The provider is having trouble. Try again later.";
    return "Enter a model name manually if the list cannot be loaded.";
}
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
