import tls from "node:tls";
import { EnvHttpProxyAgent, fetch as undiciFetch, } from "undici";
/**
 * Some networks (corporate TLS inspection, antivirus HTTPS scanning) present a
 * certificate chain that is trusted by the operating system but not by Node's
 * bundled CA store. Adding the system store keeps those connections working
 * without disabling certificate verification.
 */
function trustSystemCertificates() {
    const get = tls.getCACertificates;
    const set = tls.setDefaultCACertificates;
    if (typeof get !== "function" || typeof set !== "function")
        return;
    try {
        const bundled = get("bundled");
        const system = get("system");
        if (system.length > 0)
            set([...bundled, ...system]);
    }
    catch {
        // Fall back to the bundled store if the system store is unavailable.
    }
}
const CONNECT_TIMEOUT_MS = (() => {
    const raw = Number(process.env.WEOCODE_CONNECT_TIMEOUT);
    return Number.isFinite(raw) && raw > 0 ? raw : 30_000;
})();
let dispatcher;
/**
 * A fetch wrapper that honours HTTP_PROXY, HTTPS_PROXY and NO_PROXY.
 *
 * Node's built-in fetch ignores proxy environment variables, which makes
 * providers unreachable on many corporate and home networks. Undici's
 * EnvHttpProxyAgent reads the standard variables once and reuses the pool.
 */
export async function httpFetch(url, init = {}) {
    if (!dispatcher) {
        trustSystemCertificates();
        dispatcher = new EnvHttpProxyAgent({ connect: { timeout: CONNECT_TIMEOUT_MS } });
    }
    const response = await undiciFetch(url, { ...init, dispatcher });
    return response;
}
function describeCause(error, depth = 0) {
    if (!error || depth > 4)
        return "";
    if (typeof error === "string")
        return error;
    if (error instanceof Error) {
        const withCode = error;
        const code = withCode.code;
        const message = error.message || "";
        const inner = describeCause(withCode.cause, depth + 1);
        const label = code && !message.includes(code) ? `${code}: ${message}` : message;
        if (inner && !label.includes(inner))
            return `${label} (${inner})`;
        return label;
    }
    return String(error);
}
/**
 * Turns an undici network failure into a short, actionable hint. undici hides
 * the useful detail (timeouts, DNS failures, TLS errors) in `error.cause`.
 */
export function describeNetworkError(error) {
    const detail = describeCause(error).trim();
    const lower = detail.toLowerCase();
    let advice = "Check your connection and base URL.";
    if (lower.includes("timeout") || lower.includes("und_err_connect_timeout")) {
        advice =
            "The connection timed out. Check your network or proxy, then try again. You can raise the limit with WEOCODE_CONNECT_TIMEOUT (milliseconds).";
    }
    else if (lower.includes("self_signed_cert") ||
        lower.includes("unable_to_verify") ||
        lower.includes("certificate") ||
        lower.includes("cert_")) {
        advice =
            "The TLS certificate could not be verified. This often means a proxy or antivirus is inspecting HTTPS traffic. Update your system certificate store, or point NODE_EXTRA_CA_CERTS at the proxy's root certificate.";
    }
    else if (lower.includes("enotfound") || lower.includes("eai_again") || lower.includes("dns")) {
        advice = "The host could not be resolved. Check the base URL and your DNS settings.";
    }
    else if (lower.includes("econnrefused")) {
        advice = "The connection was refused. Check the base URL and that the server is running.";
    }
    else if (lower.includes("econnreset") || lower.includes("socket")) {
        advice = "The connection was reset. Try again, or check your proxy.";
    }
    if (!detail)
        return advice;
    return `${detail}. ${advice}`;
}
