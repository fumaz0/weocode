import { schema, stringProp, requireString, errorResult, } from "./types.js";
import { truncate } from "../util.js";
const MAX_BODY_BYTES = 1_000_000;
const OUTPUT_LIMIT = 80_000;
function decodeEntities(text) {
    return text
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
}
function htmlToText(html) {
    return decodeEntities(html
        .replace(/<script[\s\S]*?<\/script>/gi, "")
        .replace(/<style[\s\S]*?<\/style>/gi, "")
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, "")
        .replace(/<(br|hr)\s*\/?>/gi, "\n")
        .replace(/<\/(p|div|section|article|header|footer|li|h[1-6]|tr|pre)>/gi, "\n")
        .replace(/<li[^>]*>/gi, "- ")
        .replace(/<[^>]+>/g, ""))
        .replace(/[ \t]+\n/g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .replace(/[ \t]{2,}/g, " ")
        .trim();
}
export const fetchTool = {
    name: "fetch",
    description: "Fetch a URL and return its contents as text. HTML is converted to plain text. Useful for reading documentation, changelogs, and API references.",
    parameters: schema({
        url: stringProp("The http:// or https:// URL to fetch."),
    }, ["url"]),
    summarize: (input) => String(input.url ?? ""),
    async execute(input, ctx) {
        const rawUrl = requireString(input, "url");
        let url;
        try {
            url = new URL(rawUrl);
        }
        catch {
            return errorResult(`invalid URL: ${rawUrl}`);
        }
        if (url.protocol !== "http:" && url.protocol !== "https:") {
            return errorResult("only http and https URLs are supported.");
        }
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 20_000);
        const onAbort = () => controller.abort();
        ctx.signal.addEventListener("abort", onAbort, { once: true });
        try {
            const response = await fetch(url, {
                signal: controller.signal,
                redirect: "follow",
                headers: {
                    "user-agent": "weocode/0.1",
                    accept: "text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8",
                },
            });
            const contentType = response.headers.get("content-type") || "";
            if (/^(image|audio|video|application\/pdf|application\/zip|application\/octet-stream)/i.test(contentType)) {
                return errorResult(`unsupported content type: ${contentType}`);
            }
            const reader = response.body?.getReader();
            const decoder = new TextDecoder();
            let body = "";
            let bytes = 0;
            if (reader) {
                while (bytes < MAX_BODY_BYTES) {
                    const { done, value } = await reader.read();
                    if (done)
                        break;
                    bytes += value.byteLength;
                    body += decoder.decode(value, { stream: true });
                }
                try {
                    await reader.cancel();
                }
                catch {
                    // ignore
                }
            }
            body += decoder.decode();
            let text = /html/i.test(contentType) ? htmlToText(body) : body;
            if (/json/i.test(contentType)) {
                try {
                    text = JSON.stringify(JSON.parse(text), null, 2);
                }
                catch {
                    // leave as is
                }
            }
            text = truncate(text, OUTPUT_LIMIT);
            const header = `URL: ${response.url}\nStatus: ${response.status} ${response.statusText}\nContent-Type: ${contentType || "unknown"}\n`;
            return {
                content: `${header}\n${text}`,
                isError: !response.ok,
                display: text.slice(0, 1500) + (text.length > 1500 ? "\n…" : ""),
            };
        }
        catch (error) {
            if (ctx.signal.aborted)
                throw error;
            const message = controller.signal.aborted
                ? "request timed out after 20s"
                : error.message;
            return errorResult(`fetch failed: ${message}`);
        }
        finally {
            clearTimeout(timeout);
            ctx.signal.removeEventListener("abort", onAbort);
        }
    },
};
