import { jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import { PROVIDERS } from "../config.js";
import { fetchModels } from "../models.js";
import { listSessions } from "../sessions.js";
import { singleLine, formatTokens } from "../util.js";
import { MAX_VISIBLE_LIST, spinnerFrames, symbols } from "./theme.js";
function Spinner() {
    const [frame, setFrame] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setFrame((value) => (value + 1) % spinnerFrames.length), 80);
        return () => clearInterval(timer);
    }, []);
    return _jsx(Text, { dimColor: true, children: spinnerFrames[frame] });
}
function windowStart(count, index) {
    if (count <= MAX_VISIBLE_LIST)
        return 0;
    const half = Math.floor(MAX_VISIBLE_LIST / 2);
    return Math.min(Math.max(0, index - half), count - MAX_VISIBLE_LIST);
}
function ago(iso) {
    const time = new Date(iso).getTime();
    if (Number.isNaN(time))
        return "";
    const diff = Date.now() - time;
    if (diff < 60_000)
        return "just now";
    if (diff < 3_600_000)
        return `${Math.floor(diff / 60_000)}m ago`;
    if (diff < 86_400_000)
        return `${Math.floor(diff / 3_600_000)}h ago`;
    return `${Math.floor(diff / 86_400_000)}d ago`;
}
const MENU_ITEMS = ["Model", "Providers", "Sessions", "New session", "Close"];
function providerState(config, providerId) {
    if (config.provider === providerId)
        return "active";
    const stored = config.providers[providerId];
    const preset = PROVIDERS.find((provider) => provider.id === providerId);
    if (!stored)
        return "off";
    if (stored.apiKey || stored.model || stored.baseURL || preset?.keyOptional)
        return "connected";
    return "off";
}
export function Settings({ active, config, sessionId, initialMode = "menu", onChangeModel, onConnectProvider, onLoadSession, onNewSession, onDeleteSessions, onTogglePinSessions, onClose, }) {
    const { columns, rows } = useWindowSize();
    const [mode, setMode] = useState(initialMode);
    const [menuIndex, setMenuIndex] = useState(0);
    const [notice, setNotice] = useState("");
    const [models, setModels] = useState(null);
    const [modelStatus, setModelStatus] = useState("loading");
    const [modelError, setModelError] = useState("");
    const [modelFilter, setModelFilter] = useState("");
    const [modelIndex, setModelIndex] = useState(0);
    const [retry, setRetry] = useState(0);
    const [sessions, setSessions] = useState([]);
    const [sessionIndex, setSessionIndex] = useState(0);
    const [sessionFilter, setSessionFilter] = useState("");
    const [sessionFiltering, setSessionFiltering] = useState(false);
    const [sessionSelected, setSessionSelected] = useState(new Set());
    const [pendingDelete, setPendingDelete] = useState(null);
    const [providerIndex, setProviderIndex] = useState(0);
    const fetchSeq = useRef(0);
    const modelOptions = useMemo(() => {
        const ids = (models ?? []).map((model) => model.id);
        if (active.model && !ids.includes(active.model))
            ids.unshift(active.model);
        return ids;
    }, [models, active.model]);
    const visibleModels = useMemo(() => {
        const needle = modelFilter.trim().toLowerCase();
        if (!needle)
            return modelOptions;
        return modelOptions.filter((id) => id.toLowerCase().includes(needle));
    }, [modelOptions, modelFilter]);
    const visibleSessions = useMemo(() => {
        const needle = sessionFilter.trim().toLowerCase();
        if (!needle)
            return sessions;
        return sessions.filter((session) => session.title.toLowerCase().includes(needle) ||
            session.model.toLowerCase().includes(needle) ||
            session.cwd.toLowerCase().includes(needle));
    }, [sessions, sessionFilter]);
    useEffect(() => {
        if (mode !== "models")
            return;
        const seq = ++fetchSeq.current;
        const controller = new AbortController();
        setModelStatus("loading");
        setModelError("");
        const load = async () => {
            try {
                const list = await fetchModels({
                    api: active.api,
                    baseURL: active.baseURL,
                    apiKey: active.apiKey,
                    providerId: active.providerId,
                    signal: controller.signal,
                });
                if (seq !== fetchSeq.current)
                    return;
                setModels(list);
                setModelStatus("ready");
                const ids = list.map((model) => model.id);
                const index = ids.indexOf(active.model);
                setModelIndex(index >= 0 ? index : 0);
            }
            catch (error) {
                if (seq !== fetchSeq.current || controller.signal.aborted)
                    return;
                setModels(null);
                setModelStatus("error");
                setModelError(error instanceof Error ? error.message : String(error));
                setModelIndex(0);
            }
        };
        void load();
        return () => controller.abort();
    }, [mode, retry, active.api, active.baseURL, active.apiKey, active.providerId, active.model]);
    useEffect(() => {
        setModelIndex(0);
    }, [modelFilter]);
    useEffect(() => {
        setSessionIndex(0);
    }, [sessionFilter]);
    function refreshSessions() {
        const list = listSessions();
        setSessions(list);
        const ids = new Set(list.map((session) => session.id));
        setSessionSelected((current) => {
            const next = new Set([...current].filter((id) => ids.has(id)));
            return next.size === current.size ? current : next;
        });
        setSessionIndex((index) => Math.min(index, Math.max(0, list.length - 1)));
    }
    useEffect(() => {
        refreshSessions();
    }, [mode]);
    function chooseMenuItem(item) {
        setNotice("");
        if (item === "Model") {
            setModelFilter("");
            setMode("models");
            return;
        }
        if (item === "Providers") {
            const index = PROVIDERS.findIndex((provider) => provider.id === active.providerId);
            setProviderIndex(index >= 0 ? index : 0);
            setMode("providers");
            return;
        }
        if (item === "Sessions") {
            setPendingDelete(null);
            setSessionFilter("");
            setSessionFiltering(false);
            setSessionSelected(new Set());
            setMode("sessions");
            return;
        }
        if (item === "New session") {
            onNewSession();
            return;
        }
        onClose();
    }
    function selectModel() {
        const model = visibleModels[modelIndex];
        if (!model)
            return;
        onChangeModel(model);
        setNotice(`Model set to ${model}.`);
        setMode("menu");
    }
    function selectSession() {
        const session = visibleSessions[sessionIndex];
        if (!session)
            return;
        onLoadSession(session.id);
    }
    useInput((input, key) => {
        if (key.ctrl && input === "c") {
            onClose();
            return;
        }
        if (mode === "menu") {
            if (key.upArrow) {
                setMenuIndex((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow) {
                setMenuIndex((value) => Math.min(MENU_ITEMS.length - 1, value + 1));
                return;
            }
            if (key.return) {
                chooseMenuItem(MENU_ITEMS[menuIndex]);
                return;
            }
            if (key.escape) {
                onClose();
                return;
            }
            return;
        }
        if (mode === "models") {
            if (key.upArrow) {
                setModelIndex((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow) {
                setModelIndex((value) => Math.min(Math.max(0, visibleModels.length - 1), value + 1));
                return;
            }
            if (key.return) {
                selectModel();
                return;
            }
            if (key.escape) {
                setMode("menu");
                return;
            }
            if (key.ctrl && input === "r") {
                setRetry((value) => value + 1);
                return;
            }
            if (key.backspace) {
                if (modelFilter)
                    setModelFilter((value) => value.slice(0, -1));
                return;
            }
            if (key.ctrl || key.meta || key.tab || key.delete)
                return;
            const clean = input.replace(/[\u0000-\u001f\u007f]/g, "").trim();
            if (clean)
                setModelFilter((value) => value + clean);
            return;
        }
        if (mode === "providers") {
            if (key.upArrow) {
                setProviderIndex((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow) {
                setProviderIndex((value) => Math.min(PROVIDERS.length - 1, value + 1));
                return;
            }
            if (key.return || input.toLowerCase() === "c") {
                const provider = PROVIDERS[providerIndex];
                if (provider)
                    onConnectProvider(provider.id);
                return;
            }
            if (key.escape) {
                setMode("menu");
                return;
            }
            return;
        }
        // sessions
        if (pendingDelete) {
            if (input.toLowerCase() === "d" || key.return) {
                onDeleteSessions(pendingDelete);
                setPendingDelete(null);
                setSessionSelected(new Set());
                refreshSessions();
                return;
            }
            if (key.escape) {
                setPendingDelete(null);
                return;
            }
            return;
        }
        if (sessionFiltering) {
            if (key.escape) {
                setSessionFiltering(false);
                setSessionFilter("");
                return;
            }
            if (key.return) {
                setSessionFiltering(false);
                return;
            }
            if (key.backspace) {
                setSessionFilter((value) => value.slice(0, -1));
                return;
            }
            if (key.ctrl || key.meta || key.tab || key.delete)
                return;
            const clean = input.replace(/[\u0000-\u001f\u007f]/g, "").trim();
            if (clean)
                setSessionFilter((value) => value + clean);
            return;
        }
        if (key.upArrow) {
            setSessionIndex((value) => Math.max(0, value - 1));
            return;
        }
        if (key.downArrow) {
            setSessionIndex((value) => Math.min(Math.max(0, visibleSessions.length - 1), value + 1));
            return;
        }
        if (key.return) {
            selectSession();
            return;
        }
        if (key.escape) {
            if (sessionFilter) {
                setSessionFilter("");
                return;
            }
            setMode("menu");
            return;
        }
        if (input === " ") {
            const session = visibleSessions[sessionIndex];
            if (session) {
                setSessionSelected((current) => {
                    const next = new Set(current);
                    if (next.has(session.id))
                        next.delete(session.id);
                    else
                        next.add(session.id);
                    return next;
                });
            }
            return;
        }
        if (input.toLowerCase() === "a") {
            const visibleIds = visibleSessions.map((session) => session.id);
            const allSelected = visibleIds.length > 0 && visibleIds.every((id) => sessionSelected.has(id));
            setSessionSelected((current) => {
                const next = new Set(current);
                if (allSelected) {
                    for (const id of visibleIds)
                        next.delete(id);
                }
                else {
                    for (const id of visibleIds)
                        next.add(id);
                }
                return next;
            });
            return;
        }
        if (input.toLowerCase() === "n") {
            onNewSession();
            return;
        }
        if (input.toLowerCase() === "d") {
            const current = visibleSessions[sessionIndex];
            const ids = sessionSelected.size > 0
                ? [...sessionSelected]
                : current
                    ? [current.id]
                    : [];
            if (ids.length > 0)
                setPendingDelete(ids);
            return;
        }
        if (input.toLowerCase() === "p") {
            const current = visibleSessions[sessionIndex];
            const ids = sessionSelected.size > 0
                ? [...sessionSelected]
                : current
                    ? [current.id]
                    : [];
            if (ids.length > 0) {
                onTogglePinSessions(ids);
                refreshSessions();
            }
            return;
        }
        if (input.toLowerCase() === "r") {
            refreshSessions();
            return;
        }
        if (input === "/") {
            setSessionFiltering(true);
            return;
        }
    });
    const rule = "─".repeat(Math.max(24, Math.min(columns - 6, 64)));
    const modelStart = windowStart(visibleModels.length, modelIndex);
    const sessionStart = windowStart(visibleSessions.length, sessionIndex);
    const providerStart = windowStart(PROVIDERS.length, providerIndex);
    const connectedProviders = PROVIDERS.filter((provider) => providerState(config, provider.id) !== "off").length;
    const currentSession = sessions.find((session) => session.id === sessionId);
    return (_jsxs(Box, { flexDirection: "column", minHeight: rows, paddingX: 2, paddingY: 1, children: [_jsxs(Box, { flexDirection: "column", children: [_jsxs(Box, { justifyContent: "space-between", children: [_jsx(Text, { bold: true, children: "weocode \u00B7 settings" }), _jsx(Text, { dimColor: true, children: active.providerName })] }), _jsx(Text, { dimColor: true, children: rule })] }), mode === "menu" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [MENU_ITEMS.map((item, index) => {
                        const selected = index === menuIndex;
                        const value = item === "Model"
                            ? singleLine(active.model, 34)
                            : item === "Providers"
                                ? `${connectedProviders} connected`
                                : item === "Sessions"
                                    ? `${sessions.length} saved`
                                    : "";
                        return (_jsxs(Text, { dimColor: !selected, children: [_jsxs(Text, { bold: selected, children: [selected ? `${symbols.pointer} ` : "  ", item.padEnd(16)] }), value ? _jsx(Text, { dimColor: true, children: value }) : null] }, item));
                    }), notice ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.ok, " ", notice] }) })) : null, _jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 enter select \u00B7 esc close"] }) })] })) : null, mode === "models" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Choose a model" }), _jsxs(Text, { dimColor: true, children: [active.providerName, " \u00B7 ", active.baseURL] }), _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [modelStatus === "loading" ? (_jsxs(Text, { dimColor: true, children: [_jsx(Spinner, {}), " fetching models\u2026"] })) : null, modelStatus === "ready" ? (_jsxs(Text, { dimColor: true, children: [modelOptions.length, " ", modelOptions.length === 1 ? "model" : "models", " available"] })) : null, modelStatus === "error" ? (_jsxs(Box, { flexDirection: "column", children: [_jsxs(Text, { dimColor: true, wrap: "wrap", children: [symbols.warning, " Could not load models"] }), _jsx(Text, { dimColor: true, wrap: "wrap", children: modelError }), _jsx(Text, { dimColor: true, children: "Showing the current model. ctrl+r retry." })] })) : null, modelFilter ? (_jsxs(Text, { dimColor: true, children: ["filter: ", _jsx(Text, { bold: true, children: modelFilter })] })) : null] }), _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [visibleModels.slice(modelStart, modelStart + MAX_VISIBLE_LIST).map((id, index) => {
                                const absolute = modelStart + index;
                                const selected = absolute === modelIndex;
                                const isCurrent = id === active.model;
                                return (_jsxs(Text, { dimColor: !selected, children: [_jsxs(Text, { bold: selected, children: [selected ? `${symbols.pointer} ` : "  ", id] }), isCurrent ? _jsx(Text, { dimColor: true, children: " current" }) : null] }, id));
                            }), visibleModels.length === 0 ? (_jsx(Text, { dimColor: true, children: "No matches. esc back." })) : null] }), _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 type to filter \u00B7 enter select \u00B7 esc back"] })] })) : null, mode === "providers" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Providers" }), _jsxs(Text, { dimColor: true, children: [connectedProviders, " connected \u00B7 enter to connect or reconfigure"] }), _jsx(Box, { flexDirection: "column", marginTop: 1, children: PROVIDERS.slice(providerStart, providerStart + MAX_VISIBLE_LIST).map((provider, index) => {
                            const absolute = providerStart + index;
                            const selected = absolute === providerIndex;
                            const state = providerState(config, provider.id);
                            return (_jsxs(Box, { flexDirection: "column", children: [_jsxs(Text, { dimColor: !selected, wrap: "truncate-end", children: [_jsxs(Text, { bold: selected, children: [selected ? `${symbols.pointer} ` : "  ", provider.name.padEnd(18)] }), state === "active" ? (_jsxs(Text, { bold: true, children: [" ", symbols.ok, " active"] })) : state === "connected" ? (_jsxs(Text, { dimColor: true, children: [" ", symbols.ok, " connected"] })) : (_jsx(Text, { dimColor: true, children: " not connected" }))] }), columns >= 80 ? (_jsxs(Text, { dimColor: true, children: ["    ", provider.description] })) : null] }, provider.id));
                        }) }), _jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 enter connect \u00B7 esc back"] }) })] })) : null, mode === "sessions" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Sessions" }), _jsxs(Text, { dimColor: true, children: [sessionFilter
                                ? `${visibleSessions.length} of ${sessions.length} · filter: ${sessionFilter}${sessionFiltering ? "▌" : ""}`
                                : `${sessions.length} saved`, currentSession ? ` · current: ${singleLine(currentSession.title, 28)}` : ""] }), sessionFiltering ? (_jsx(Text, { dimColor: true, children: "type to search \u00B7 enter apply \u00B7 esc clear" })) : null, _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [visibleSessions.length === 0 ? (_jsx(Text, { dimColor: true, children: sessions.length === 0
                                    ? "No saved sessions yet. Send a message to create one."
                                    : "No sessions match the filter." })) : null, visibleSessions
                                .slice(sessionStart, sessionStart + MAX_VISIBLE_LIST)
                                .map((session, index) => {
                                const absolute = sessionStart + index;
                                const selected = absolute === sessionIndex;
                                const isCurrent = session.id === sessionId;
                                const marked = sessionSelected.has(session.id);
                                const tokens = (session.usage?.inputTokens ?? 0) + (session.usage?.outputTokens ?? 0);
                                return (_jsxs(Box, { flexDirection: "column", children: [_jsxs(Text, { dimColor: !selected, children: [_jsx(Text, { dimColor: true, children: marked ? "[x] " : "[ ] " }), _jsxs(Text, { bold: selected, children: [selected ? `${symbols.pointer} ` : "  ", singleLine(session.title, Math.max(20, columns - 40))] }), session.pinned ? _jsx(Text, { bold: true, children: " \u2605" }) : null, isCurrent ? _jsx(Text, { dimColor: true, children: " current" }) : null] }), _jsxs(Text, { dimColor: true, children: ["      ", ago(session.updatedAt), " \u00B7 ", session.messageCount, " msg \u00B7", " ", singleLine(session.model || "(model)", 20), tokens > 0 ? ` · ${formatTokens(tokens)} tok` : ""] })] }, session.id));
                            })] }), pendingDelete ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.warning, " Delete ", pendingDelete.length, " ", pendingDelete.length === 1 ? "session" : "sessions", "? press d again \u00B7 esc cancel"] }) })) : null, sessionSelected.size > 0 ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [sessionSelected.size, " selected \u00B7 d delete selected"] }) })) : null, _jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 space select \u00B7 a all \u00B7 / search \u00B7 enter open \u00B7 n new \u00B7 p pin \u00B7 d delete \u00B7 esc back"] }) })] })) : null, _jsx(Box, { flexGrow: 1 }), _jsx(Text, { dimColor: true, children: "ctrl+w or esc close \u00B7 ctrl+c close" })] }));
}
