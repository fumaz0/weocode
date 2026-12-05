import { describeNetworkError, httpFetch } from "../http.js";
import { singleLine } from "../util.js";
import { errorResult, numberProp, optionalNumber, requireString, schema, stringProp, } from "./types.js";
function decodeEntities(text) {
    return text
        .replace(/&amp;/gi, "&")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&#x27;/gi, "'")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&nbsp;/gi, " ")
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number.parseInt(code, 10)));
}
function stripTags(html) {
    return decodeEntities(html.replace(/<[^>]+>/g, " "))
        .replace(/\s+/g, " ")
        .trim();
}
function unwrapUrl(url) {
    try {
        const parsed = new URL(url, "https://duckduckgo.com");
        const target = parsed.searchParams.get("uddg");
        if (target)
            return decodeURIComponent(target);
        return parsed.toString();
    }
    catch {
        return url;
    }
}
function parseResults(html) {
    const links = [];
    const linkPattern = /<a[^>]+class=["'](?:result-link|result__a)["'][^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let match;
    while ((match = linkPattern.exec(html))) {
        const url = unwrapUrl(decodeEntities(match[1] ?? ""));
        const title = stripTags(match[2] ?? "");
        if (url && title)
            links.push({ title, url });
    }
    const snippets = [];
    const snippetPattern = /<(?:td|a|div)[^>]+class=["'](?:result-snippet|result__snippet)["'][^>]*>([\s\S]*?)<\/(?:td|a|div)>/gi;
    while ((match = snippetPattern.exec(html))) {
        snippets.push(stripTags(match[1] ?? ""));
    }
    const results = [];
    const count = Math.max(links.length, snippets.length);
    for (let index = 0; index < count; index += 1) {
        const link = links[index];
        const snippet = snippets[index] ?? "";
        if (link)
            results.push({ ...link, snippet });
    }
    return results;
}
export const websearchTool = {
    name: "websearch",
    description: "Search the web and return result titles, URLs, and snippets. Use for current documentation, errors, versions, and anything not in the repository. Follow up with fetch when you need the full page.",
    parameters: schema({
        query: stringProp("Search query."),
        maxResults: numberProp("Number of results to return (1-10, default 5)."),
    }, ["query"]),
    summarize: (input) => singleLine(String(input.query ?? ""), 100),
    async execute(input, ctx) {
        const query = requireString(input, "query");
        const limit = Math.min(10, Math.max(1, Math.floor(optionalNumber(input, "maxResults") ?? 5)));
        const base = process.env.WEOCODE_SEARCH_URL?.trim() || "https://lite.duckduckgo.com/lite/";
        const separator = base.includes("?") ? "&" : "?";
        const url = `${base}${separator}q=${encodeURIComponent(query)}`;
        try {
            const response = await httpFetch(url, {
                headers: {
                    accept: "text/html,application/xhtml+xml",
                    "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36",
                },
                signal: ctx.signal,
            });
            if (!response.ok) {
                return errorResult(`Search returned HTTP ${response.status}. Try a different query.`);
            }
            const html = await response.text();
            const results = parseResults(html).slice(0, limit);
            if (results.length === 0) {
                return errorResult("The search returned no parseable results. Try a different query or use fetch on a known URL.");
            }
            return {
                content: results
                    .map((result, index) => `${index + 1}. ${result.title}\n   ${result.url}${result.snippet ? `\n   ${result.snippet}` : ""}`)
                    .join("\n\n"),
                display: results
                    .slice(0, 3)
                    .map((result) => `${result.title} · ${result.url}`)
                    .join("\n"),
            };
        }
        catch (error) {
            return errorResult(`Search failed: ${describeNetworkError(error)}`);
        }
    },
};
