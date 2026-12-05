import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp, useBoxMetrics, useInput, usePaste, useWindowSize, } from "ink";
import { Agent } from "../agent.js";
import { createConfig, getActiveConfig, isConfigUsable, saveConfig, } from "../config.js";
import { getTool } from "../tools/index.js";
import { fetchModels } from "../models.js";
import { checkForUpdate, runSelfUpdate } from "../update.js";
import { formatDoctor, runDoctor } from "../doctor.js";
import { formatDuration, formatTokens, displayPath, resolvePath, sanitizeTerminalText, singleLine } from "../util.js";
import { VERSION } from "../version.js";
import { InputBox } from "./InputBox.js";
import { Logo } from "./Logo.js";
import { Markdown } from "./Markdown.js";
import { ItemView } from "./Message.js";
import { Onboarding } from "./Onboarding.js";
import { Settings } from "./Settings.js";
import { Pet } from "./Pet.js";
import { symbols, spinnerFrames } from "./theme.js";
import { parseWheelEvents } from "./mouse.js";
import { deleteSession, deriveTitle, exportSession, importSession, listSessions, loadSession, newSessionId, saveSession, toggleSessionPin, } from "../sessions.js";
const EMPTY_LIVE = { text: "", reasoning: "", tool: null };
function Spinner() {
    const [frame, setFrame] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setFrame((value) => (value + 1) % spinnerFrames.length), 80);
        return () => clearInterval(timer);
    }, []);
    return _jsx(Text, { dimColor: true, children: spinnerFrames[frame] });
}
function Elapsed({ startedAt }) {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(timer);
    }, []);
    return _jsx(Text, { dimColor: true, children: formatDuration(now - startedAt) });
}
function toolTitle(call) {
    const tool = getTool(call.name);
    let summary = "";
    try {
        summary = tool?.summarize?.(call.input) ?? "";
    }
    catch {
        summary = "";
    }
    if (!summary) {
        const keys = Object.keys(call.input);
        summary = keys.length > 0 ? keys.map((key) => `${key}=${String(call.input[key])}`).join(" ") : call.name;
    }
    return singleLine(sanitizeTerminalText(summary), 110);
}
function Reasoning({ text }) {
    const lines = sanitizeTerminalText(text).trimEnd().split("\n").slice(-5);
    return (_jsx(Box, { flexDirection: "column", children: lines.map((line, index) => (_jsxs(Text, { dimColor: true, italic: true, wrap: "wrap", children: ["  │ ", line] }, index))) }));
}
function LiveArea({ live }) {
    if (!live.text && !live.reasoning && !live.tool)
        return null;
    const liveLines = live.text.split("\n");
    const clipped = liveLines.length > 18;
    const liveText = clipped ? liveLines.slice(-18).join("\n") : live.text;
    return (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [live.tool ? (_jsxs(Text, { wrap: "wrap", children: [_jsx(Text, { bold: true, children: live.tool.call.name }), _jsxs(Text, { dimColor: true, children: [" ", toolTitle(live.tool.call)] })] })) : null, !live.tool && (live.text || live.reasoning) ? (_jsxs(_Fragment, { children: [_jsx(Text, { bold: true, children: "weocode" }), clipped ? _jsxs(Text, { dimColor: true, children: [symbols.ellipsis, " earlier lines are shown when complete"] }) : null, live.reasoning && !live.text ? _jsx(Reasoning, { text: live.reasoning }) : null, live.text ? _jsx(Markdown, { text: liveText }) : null] })) : null] }));
}
function QuestionPanel({ request, index, }) {
    return (_jsxs(Box, { flexDirection: "column", marginTop: 1, flexShrink: 0, children: [_jsxs(Text, { bold: true, children: ["? ", request.question] }), request.options.map((option, optionIndex) => {
                const selected = optionIndex === index;
                return (_jsxs(Text, { dimColor: !selected, children: [_jsxs(Text, { bold: selected, children: [selected ? `${symbols.pointer} ` : "  ", optionIndex + 1, ". ", option.label] }), option.description ? _jsxs(Text, { dimColor: true, children: [" \u2014 ", option.description] }) : null] }, `${option.label}-${optionIndex}`));
            }), _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " choose \u00B7 enter confirm \u00B7 1-", request.options.length, " quick select \u00B7 esc cancel"] })] }));
}
function PermissionPanel({ request }) {
    return (_jsxs(Box, { flexDirection: "column", marginTop: 1, flexShrink: 0, children: [_jsxs(Text, { bold: true, children: [symbols.warning, " Allow ", request.key, "?"] }), _jsxs(Text, { wrap: "truncate-end", children: [request.title, request.detail ? _jsxs(Text, { dimColor: true, children: [" \u00B7 ", request.detail] }) : null] }), _jsx(Text, { dimColor: true, children: "y allow once \u00B7 a always \u00B7 n deny \u00B7 esc stop" })] }));
}
const HELP_TEXT = `**Commands**
- \`/help\` — show this help
- \`/new\` — start a new session
- \`/clear\` — clear the conversation (alias for /new)
- \`/sessions\` — open the saved sessions list
- \`/settings\` — open the settings menu
- \`/plan\` — toggle read-only plan mode
- \`/pet\` — toggle the little terminal cat
- \`/compact\` — summarize older messages to free context
- \`/export [file]\` — export the current session
- \`/import <file>\` — import a saved session
- \`/doctor\` — check config, network, tools, and instructions
- \`/update\` — check for and install a newer weocode
- \`/model\` — list models from the provider endpoint
- \`/model <name>\` — switch the active model
- \`/setup\` — change provider, endpoint, or API key
- \`/exit\` — quit weocode

**Keyboard**
- enter — send
- shift+enter or ctrl+j — new line
- esc — stop the current task
- ctrl+w — open settings
- page up / page down — scroll the conversation
- ctrl+c — abort, or quit when idle
- up/down — prompt history`;
function KeyHints({ items }) {
    return (_jsx(Box, { flexWrap: "wrap", justifyContent: "center", children: items.map(([key, label], index) => (_jsxs(React.Fragment, { children: [index > 0 ? _jsx(Text, { dimColor: true, children: " \u00B7 " }) : null, _jsx(Text, { bold: true, children: key }), _jsxs(Text, { dimColor: true, children: [" ", label] })] }, key))) }));
}
function LandingScreen({ active, columns, rows, input, cursor, update, pet, }) {
    const width = Math.min(76, Math.max(32, columns - 8));
    return (_jsxs(Box, { flexDirection: "column", height: rows, width: "100%", paddingX: 2, paddingY: 1, children: [_jsxs(Box, { flexGrow: 1, flexDirection: "column", alignItems: "center", justifyContent: "center", children: [_jsx(Logo, { width: columns }), _jsx(Box, { marginTop: 1, children: _jsx(Text, { dimColor: true, children: "terminal coding agent" }) }), update ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.up, " v", update.latest, " available \u00B7 /update"] }) })) : null, pet && rows >= 8 ? (_jsx(Box, { width: "100%", flexShrink: 0, children: _jsx(Pet, { mood: "idle", columns: columns }) })) : null, _jsx(Box, { marginTop: 1, width: width, flexShrink: 0, children: _jsx(InputBox, { value: input, cursor: cursor, placeholder: "Ask weocode to build something\u2026" }) }), _jsx(Box, { marginTop: 1, children: _jsx(KeyHints, { items: [
                                ["enter", "send"],
                                ["shift+enter", "newline"],
                                ["ctrl+w", "settings"],
                                ["/help", "commands"],
                            ] }) })] }), _jsxs(Box, { justifyContent: "space-between", children: [_jsxs(Text, { dimColor: true, children: [active.providerName, " \u00B7 ", singleLine(active.model, 30)] }), _jsxs(Text, { dimColor: true, children: ["v", VERSION] })] })] }));
}
export function App({ initialConfig, cwd }) {
    const { exit } = useApp();
    const { columns, rows } = useWindowSize();
    const [config, setConfig] = useState(initialConfig);
    const configRef = useRef(initialConfig);
    const [screen, setScreen] = useState(initialConfig && isConfigUsable(initialConfig) ? "chat" : "setup");
    const [settingsMode, setSettingsMode] = useState("menu");
    const [setupProvider, setSetupProvider] = useState(undefined);
    const setupReturnRef = useRef("chat");
    const [messages, setMessages] = useState([]);
    const messagesRef = useRef([]);
    const itemIdRef = useRef(1);
    const [sessionId, setSessionId] = useState(() => newSessionId());
    const sessionIdRef = useRef(sessionId);
    const sessionCreatedRef = useRef(new Date().toISOString());
    const sessionTitleRef = useRef("New session");
    const pinnedRef = useRef(false);
    const pendingHistoryRef = useRef(null);
    const restoredRef = useRef(false);
    const [usage, setUsage] = useState({ input: 0, output: 0 });
    const usageRef = useRef({ input: 0, output: 0 });
    const [input, setInput] = useState("");
    const [cursor, setCursor] = useState(0);
    const inputRef = useRef({ text: "", cursor: 0 });
    const historyRef = useRef([]);
    const historyPosRef = useRef(null);
    const draftRef = useRef("");
    const [busy, setBusy] = useState(false);
    const busyRef = useRef(false);
    const [stopping, setStopping] = useState(false);
    const [turnStartedAt, setTurnStartedAt] = useState(0);
    const turnRef = useRef(null);
    const agentRef = useRef(null);
    const [permission, setPermission] = useState(null);
    const permissionRef = useRef(null);
    const [question, setQuestion] = useState(null);
    const [questionIndex, setQuestionIndex] = useState(0);
    const questionRef = useRef(null);
    const [planMode, setPlanModeState] = useState(false);
    const planModeRef = useRef(false);
    const [petVisible, setPetVisible] = useState(true);
    const [petError, setPetError] = useState(false);
    const [live, setLive] = useState(EMPTY_LIVE);
    const liveRef = useRef({ text: "", reasoning: "", tool: null });
    const flushTimerRef = useRef(null);
    const [updateInfo, setUpdateInfo] = useState(null);
    const [updateProgress, setUpdateProgress] = useState(null);
    const updateCheckedRef = useRef(false);
    const updatingRef = useRef(false);
    const active = config ? getActiveConfig(config) : null;
    const viewportRef = useRef(null);
    const contentRef = useRef(null);
    const viewport = useBoxMetrics(viewportRef);
    const content = useBoxMetrics(contentRef);
    const viewportHeight = viewport.clientHeight;
    const maxScrollTop = Math.max(0, content.height - viewportHeight);
    const [scrollRequest, setScrollRequest] = useState(Number.POSITIVE_INFINITY);
    const scrollTop = viewportHeight > 0 ? Math.min(scrollRequest, maxScrollTop) : 0;
    const scrollMetaRef = useRef({ top: 0, max: 0 });
    scrollMetaRef.current = { top: scrollTop, max: maxScrollTop };
    const visibleMessages = useMemo(() => (messages.length > 240 ? messages.slice(-240) : messages), [messages]);
    useEffect(() => {
        if (restoredRef.current)
            return;
        if (!config || !isConfigUsable(config))
            return;
        restoredRef.current = true;
        const latest = listSessions().find((session) => session.cwd === cwd && session.messageCount > 0);
        if (!latest)
            return;
        const stored = loadSession(latest.id);
        if (!stored)
            return;
        sessionIdRef.current = stored.id;
        setSessionId(stored.id);
        sessionCreatedRef.current = stored.createdAt;
        sessionTitleRef.current = stored.title;
        pinnedRef.current = Boolean(stored.pinned);
        messagesRef.current = stored.items;
        setMessages(stored.items);
        itemIdRef.current = stored.items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        pendingHistoryRef.current = stored.messages;
        restoreUsage(stored.usage);
        setScrollRequest(Number.POSITIVE_INFINITY);
    }, [config, cwd]);
    useEffect(() => {
        if (process.env.WEOCODE_DISABLE_UPDATE_CHECK === "1")
            return;
        if (updateCheckedRef.current || !config || !isConfigUsable(config))
            return;
        updateCheckedRef.current = true;
        let cancelled = false;
        void checkForUpdate().then((info) => {
            if (!cancelled && info?.available)
                setUpdateInfo(info);
        });
        return () => {
            cancelled = true;
        };
    }, [config]);
    useEffect(() => {
        if (screen !== "chat" || !process.stdin.isTTY || !process.stdout.isTTY)
            return;
        const enable = "\x1b[?1000h\x1b[?1006h";
        const disable = "\x1b[?1000l\x1b[?1006l";
        process.stdout.write(enable);
        const onData = (chunk) => {
            const directions = parseWheelEvents(chunk.toString());
            if (directions.length === 0)
                return;
            for (const direction of directions) {
                const { top, max } = scrollMetaRef.current;
                if (direction === "up") {
                    setScrollRequest(Math.max(0, top - 3));
                }
                else {
                    const next = top + 3;
                    setScrollRequest(next >= max - 1 ? Number.POSITIVE_INFINITY : next);
                }
            }
        };
        process.stdin.on("data", onData);
        return () => {
            process.stdin.off("data", onData);
            process.stdout.write(disable);
        };
    }, [screen]);
    const askPermission = useCallback((request) => {
        return new Promise((resolve) => {
            permissionRef.current = { resolve };
            setPermission(request);
        });
    }, []);
    const askQuestion = useCallback((request) => {
        return new Promise((resolve) => {
            questionRef.current = { resolve };
            setQuestion(request);
            setQuestionIndex(0);
        });
    }, []);
    function updateInput(text, nextCursor = text.length) {
        inputRef.current = { text, cursor: nextCursor };
        setInput(text);
        setCursor(nextCursor);
    }
    function resetUsage() {
        usageRef.current = { input: 0, output: 0 };
        setUsage({ input: 0, output: 0 });
    }
    function restoreUsage(next) {
        usageRef.current = {
            input: next?.inputTokens ?? 0,
            output: next?.outputTokens ?? 0,
        };
        setUsage({ ...usageRef.current });
    }
    function addUsage(next) {
        if (!next)
            return;
        usageRef.current = {
            input: usageRef.current.input + (next.inputTokens ?? 0),
            output: usageRef.current.output + (next.outputTokens ?? 0),
        };
        setUsage({ ...usageRef.current });
    }
    function resetLive() {
        if (flushTimerRef.current) {
            clearTimeout(flushTimerRef.current);
            flushTimerRef.current = null;
        }
        liveRef.current = { text: "", reasoning: "", tool: null };
        setLive(EMPTY_LIVE);
    }
    function flushLive() {
        const current = liveRef.current;
        setLive({
            text: current.text,
            reasoning: current.reasoning,
            tool: current.tool,
        });
    }
    function scheduleLiveFlush() {
        if (flushTimerRef.current)
            return;
        flushTimerRef.current = setTimeout(() => {
            flushTimerRef.current = null;
            flushLive();
        }, 50);
    }
    function addItem(item) {
        const id = itemIdRef.current++;
        const next = { ...item, id };
        messagesRef.current = [...messagesRef.current, next];
        setMessages(messagesRef.current);
    }
    function setBusyState(value) {
        busyRef.current = value;
        setBusy(value);
    }
    function getAgent() {
        if (!agentRef.current) {
            const current = configRef.current;
            if (!current)
                throw new Error("No configuration.");
            const agent = new Agent({
                active: getActiveConfig(current),
                cwd,
                onPermission: askPermission,
                onQuestion: askQuestion,
                planMode: planModeRef.current,
            });
            if (pendingHistoryRef.current) {
                agent.setHistory(pendingHistoryRef.current);
                pendingHistoryRef.current = null;
            }
            agentRef.current = agent;
        }
        return agentRef.current;
    }
    function persistSession() {
        const current = configRef.current;
        const agent = agentRef.current;
        if (!current || !agent)
            return;
        if (messagesRef.current.length === 0)
            return;
        const activeConfig = getActiveConfig(current);
        try {
            saveSession({
                version: 1,
                id: sessionIdRef.current,
                title: sessionTitleRef.current,
                createdAt: sessionCreatedRef.current,
                updatedAt: new Date().toISOString(),
                providerId: activeConfig.providerId,
                model: activeConfig.model,
                cwd,
                messageCount: agent.messages.filter((message) => message.role !== "system").length,
                usage: {
                    inputTokens: usageRef.current.input,
                    outputTokens: usageRef.current.output,
                },
                pinned: pinnedRef.current,
                messages: agent.messages,
                items: messagesRef.current.slice(-400).map((item) => item.kind === "tool" && item.output && item.output.length > 8_000
                    ? { ...item, output: `${item.output.slice(0, 8_000)}\n… truncated` }
                    : item),
            });
        }
        catch {
            // Sessions are a convenience; never block the chat on a write failure.
        }
    }
    function handleAgentEvent(event) {
        switch (event.type) {
            case "assistant_start":
                resetLive();
                break;
            case "text_delta":
                liveRef.current = {
                    ...liveRef.current,
                    text: liveRef.current.text + event.delta,
                };
                scheduleLiveFlush();
                break;
            case "reasoning_delta":
                liveRef.current = {
                    ...liveRef.current,
                    reasoning: liveRef.current.reasoning + event.delta,
                };
                scheduleLiveFlush();
                break;
            case "assistant_done":
                if (event.usage)
                    addUsage(event.usage);
                if (event.text.trim()) {
                    addItem({ kind: "assistant", text: event.text });
                }
                resetLive();
                break;
            case "tool_start":
                liveRef.current = {
                    text: "",
                    reasoning: "",
                    tool: { call: event.call, startedAt: Date.now() },
                };
                flushLive();
                break;
            case "tool_end": {
                addItem({
                    kind: "tool",
                    name: event.call.name,
                    title: toolTitle(event.call),
                    output: event.display ?? event.content,
                    isError: event.isError,
                    durationMs: event.durationMs,
                });
                liveRef.current = { ...liveRef.current, tool: null };
                flushLive();
                break;
            }
            case "notice":
                addItem({ kind: "notice", text: event.message });
                break;
            case "error":
                setPetError(true);
                addItem({ kind: "error", message: event.message, hint: event.hint });
                break;
            case "done":
                break;
        }
    }
    async function runTurn(text) {
        const agent = getAgent();
        setBusyState(true);
        setStopping(false);
        setPetError(false);
        resetLive();
        const controller = new AbortController();
        const startedAt = Date.now();
        setTurnStartedAt(startedAt);
        turnRef.current = { controller, startedAt };
        addItem({ kind: "user", text });
        try {
            await agent.run(text, controller.signal, handleAgentEvent);
        }
        catch (error) {
            addItem({
                kind: "error",
                message: error.message || String(error),
            });
        }
        finally {
            const pending = permissionRef.current;
            if (pending) {
                permissionRef.current = null;
                setPermission(null);
                pending.resolve("deny");
            }
            const pendingQuestion = questionRef.current;
            if (pendingQuestion) {
                questionRef.current = null;
                setQuestion(null);
                pendingQuestion.resolve("The user cancelled the question.");
            }
            resetLive();
            setBusyState(false);
            setStopping(false);
            turnRef.current = null;
            persistSession();
        }
    }
    function decidePermission(decision) {
        const pending = permissionRef.current;
        if (!pending)
            return;
        permissionRef.current = null;
        setPermission(null);
        pending.resolve(decision);
    }
    function answerQuestion(answer) {
        const pending = questionRef.current;
        if (!pending)
            return;
        questionRef.current = null;
        setQuestion(null);
        addItem({ kind: "notice", text: `Answer: ${answer}` });
        pending.resolve(answer);
    }
    function togglePlanMode() {
        if (busyRef.current) {
            addItem({ kind: "notice", text: "Stop the current task first (esc)." });
            return;
        }
        const next = !planModeRef.current;
        planModeRef.current = next;
        setPlanModeState(next);
        agentRef.current?.setPlanMode(next);
        addItem({
            kind: "notice",
            text: next
                ? "Plan mode on: read-only. Inspect the workspace, then /plan to implement."
                : "Plan mode off: file writes and commands are available again.",
        });
    }
    function togglePet() {
        const next = !petVisible;
        setPetVisible(next);
        addItem({ kind: "notice", text: next ? "Pet on." : "Pet off." });
    }
    function stopCurrent() {
        if (!busyRef.current)
            return;
        setStopping(true);
        const pending = permissionRef.current;
        if (pending) {
            permissionRef.current = null;
            setPermission(null);
            pending.resolve("deny");
        }
        const pendingQuestion = questionRef.current;
        if (pendingQuestion) {
            questionRef.current = null;
            setQuestion(null);
            pendingQuestion.resolve("The user cancelled the question.");
        }
        turnRef.current?.controller.abort();
    }
    function insertText(raw) {
        const clean = raw
            .replace(/\r\n?/g, "\n")
            .replace(/\t/g, "  ")
            .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
        if (!clean)
            return;
        const current = inputRef.current;
        if (current.text.length + clean.length > 20_000)
            return;
        const next = current.text.slice(0, current.cursor) + clean + current.text.slice(current.cursor);
        updateInput(next, current.cursor + clean.length);
        historyPosRef.current = null;
    }
    function historyPrev() {
        const history = historyRef.current;
        if (history.length === 0)
            return;
        const next = historyPosRef.current === null ? history.length - 1 : Math.max(0, historyPosRef.current - 1);
        if (historyPosRef.current === null) {
            draftRef.current = inputRef.current.text;
        }
        historyPosRef.current = next;
        updateInput(history[next]);
    }
    function historyNext() {
        if (historyPosRef.current === null)
            return;
        const next = historyPosRef.current + 1;
        if (next >= historyRef.current.length) {
            historyPosRef.current = null;
            updateInput(draftRef.current);
        }
        else {
            historyPosRef.current = next;
            updateInput(historyRef.current[next]);
        }
    }
    function applyTextEdit(edit) {
        const current = inputRef.current;
        const result = edit(current.text, current.cursor);
        if (!result)
            return;
        updateInput(result.value, result.cursor);
        historyPosRef.current = null;
    }
    function startNewSession() {
        if (busyRef.current) {
            addItem({ kind: "notice", text: "Stop the current task first (esc)." });
            return;
        }
        agentRef.current = null;
        pendingHistoryRef.current = null;
        sessionIdRef.current = newSessionId();
        setSessionId(sessionIdRef.current);
        sessionCreatedRef.current = new Date().toISOString();
        sessionTitleRef.current = "New session";
        pinnedRef.current = false;
        messagesRef.current = [];
        setMessages([]);
        resetUsage();
        setScrollRequest(Number.POSITIVE_INFINITY);
        setScreen("chat");
    }
    function clearSession() {
        startNewSession();
    }
    function loadSessionById(id) {
        if (busyRef.current) {
            addItem({ kind: "notice", text: "Stop the current task first (esc)." });
            return;
        }
        const stored = loadSession(id);
        if (!stored) {
            addItem({ kind: "error", message: `Could not load session ${id}.` });
            setScreen("chat");
            return;
        }
        sessionIdRef.current = stored.id;
        setSessionId(stored.id);
        sessionCreatedRef.current = stored.createdAt;
        sessionTitleRef.current = stored.title;
        pinnedRef.current = Boolean(stored.pinned);
        messagesRef.current = stored.items;
        setMessages(stored.items);
        itemIdRef.current = stored.items.reduce((max, item) => Math.max(max, item.id), 0) + 1;
        agentRef.current = null;
        pendingHistoryRef.current = stored.messages;
        restoreUsage(stored.usage);
        setScrollRequest(Number.POSITIVE_INFINITY);
        setScreen("chat");
    }
    function removeSessions(ids) {
        for (const id of ids)
            deleteSession(id);
        if (ids.includes(sessionIdRef.current)) {
            agentRef.current = null;
            pendingHistoryRef.current = null;
            sessionIdRef.current = newSessionId();
            setSessionId(sessionIdRef.current);
            sessionCreatedRef.current = new Date().toISOString();
            sessionTitleRef.current = "New session";
            pinnedRef.current = false;
            messagesRef.current = [];
            setMessages([]);
            resetUsage();
        }
    }
    function togglePins(ids) {
        for (const id of ids) {
            const pinned = toggleSessionPin(id);
            if (pinned !== null && id === sessionIdRef.current) {
                pinnedRef.current = pinned;
            }
        }
    }
    function openSettings(mode = "menu") {
        if (busyRef.current || permissionRef.current)
            return;
        setSettingsMode(mode);
        setScreen("settings");
    }
    function openSetup(providerId) {
        if (busyRef.current || permissionRef.current)
            return;
        setupReturnRef.current = providerId ? "settings" : "chat";
        setSetupProvider(providerId);
        setScreen("setup");
    }
    function switchModel(model, silent = false) {
        const current = configRef.current;
        if (!current)
            return;
        const updated = createConfig(current.provider, { model }, current);
        try {
            saveConfig(updated);
            configRef.current = updated;
            setConfig(updated);
            agentRef.current?.setActive(getActiveConfig(updated));
            persistSession();
            if (!silent)
                addItem({ kind: "notice", text: `Model set to ${model}.` });
        }
        catch (error) {
            addItem({
                kind: "error",
                message: `Could not save model: ${error.message}`,
            });
        }
    }
    async function showModels() {
        const current = configRef.current;
        if (!current)
            return;
        const activeConfig = getActiveConfig(current);
        addItem({
            kind: "info",
            text: `Current model: \`${activeConfig.model}\`\n\nFetching models from ${activeConfig.providerName}…`,
        });
        try {
            const models = await fetchModels({
                api: activeConfig.api,
                baseURL: activeConfig.baseURL,
                apiKey: activeConfig.apiKey,
                providerId: activeConfig.providerId,
            });
            if (models.length === 0) {
                addItem({
                    kind: "info",
                    text: "The endpoint returned no models. Use `/model <name>` to set one manually.",
                });
                return;
            }
            const shown = models.slice(0, 80);
            const suffix = models.length > shown.length
                ? `\n\n… and ${models.length - shown.length} more.`
                : "";
            addItem({
                kind: "info",
                text: `**Models from ${activeConfig.providerName}** (${models.length})\n\n${shown
                    .map((model) => `- \`${model.id}\``)
                    .join("\n")}${suffix}\n\nUse \`/model <name>\` to switch.`,
            });
        }
        catch (error) {
            addItem({
                kind: "error",
                message: `Could not load models: ${error.message}`,
            });
        }
    }
    async function showDoctor() {
        addItem({ kind: "info", text: "Running doctor…" });
        const report = await runDoctor({ cwd });
        addItem(report.ok
            ? { kind: "info", text: formatDoctor(report) }
            : {
                kind: "error",
                message: formatDoctor(report),
                hint: "Fix the failed checks above, then run /doctor again.",
            });
    }
    function compactChat() {
        if (busyRef.current || permissionRef.current || questionRef.current) {
            addItem({ kind: "notice", text: "Stop the current task first (esc)." });
            return;
        }
        const agent = agentRef.current;
        if (!agent) {
            addItem({ kind: "notice", text: "There is no conversation to compact yet." });
            return;
        }
        const result = agent.compactSession(6);
        if (!result) {
            addItem({ kind: "notice", text: "Not enough history to compact." });
            return;
        }
        addItem({
            kind: "notice",
            text: `Compacted ${result.removed} earlier messages (${formatTokens(result.beforeTokens)} → ${formatTokens(result.afterTokens)} tokens).`,
        });
        persistSession();
    }
    function exportCurrent(argument) {
        const agent = agentRef.current;
        if (!agent) {
            addItem({ kind: "notice", text: "There is no session to export yet." });
            return;
        }
        persistSession();
        const sessionId = sessionIdRef.current;
        const file = resolvePath(cwd, argument.trim() || `weocode-session-${sessionId}.json`);
        const exported = exportSession(sessionId, file);
        if (!exported) {
            addItem({ kind: "error", message: `Could not export session ${sessionId}.` });
            return;
        }
        addItem({ kind: "notice", text: `Exported session to ${displayPath(cwd, file)}` });
    }
    function importFromFile(argument) {
        if (busyRef.current || permissionRef.current || questionRef.current) {
            addItem({ kind: "notice", text: "Stop the current task first (esc)." });
            return;
        }
        const file = argument.trim();
        if (!file) {
            addItem({ kind: "notice", text: "Usage: /import <file.json>" });
            return;
        }
        try {
            const session = importSession(resolvePath(cwd, file));
            addItem({
                kind: "notice",
                text: `Imported ${session.title} (${session.id}).`,
            });
            loadSessionById(session.id);
        }
        catch (error) {
            addItem({
                kind: "error",
                message: `Could not import ${file}: ${error.message}`,
            });
        }
    }
    async function runUpdate() {
        if (busyRef.current || permissionRef.current || updatingRef.current)
            return;
        updatingRef.current = true;
        try {
            let info = updateInfo;
            if (!info) {
                addItem({ kind: "info", text: "Checking for updates…" });
                setUpdateProgress("Checking for updates…");
                const checked = await checkForUpdate();
                if (checked?.available) {
                    setUpdateInfo(checked);
                    info = checked;
                }
                else if (checked) {
                    addItem({ kind: "notice", text: `weocode v${VERSION} is up to date.` });
                    return;
                }
                else {
                    addItem({
                        kind: "notice",
                        text: "Could not check for updates. Installing the latest release anyway…",
                    });
                }
            }
            else if (!info.available) {
                addItem({ kind: "notice", text: `weocode v${VERSION} is up to date.` });
                return;
            }
            if (info) {
                addItem({ kind: "info", text: `Updating weocode to v${info.latest}…` });
            }
            const result = await runSelfUpdate((message) => setUpdateProgress(message));
            if (result.ok) {
                setUpdateInfo(null);
                addItem({ kind: "notice", text: result.message });
            }
            else {
                addItem({
                    kind: "error",
                    message: result.message,
                    hint: "If the running install cannot be replaced, reinstall with the one-line command from the README.",
                });
            }
        }
        finally {
            setUpdateProgress(null);
            updatingRef.current = false;
        }
    }
    function handleCommand(raw) {
        const [name, ...rest] = raw.slice(1).trim().split(/\s+/);
        const argument = rest.join(" ").trim();
        switch ((name ?? "").toLowerCase()) {
            case "help":
                addItem({ kind: "info", text: HELP_TEXT });
                break;
            case "clear":
            case "new":
                clearSession();
                break;
            case "model": {
                if (!argument) {
                    void showModels();
                    return;
                }
                switchModel(argument);
                break;
            }
            case "setup":
                openSetup();
                break;
            case "settings":
                openSettings("menu");
                break;
            case "plan":
                togglePlanMode();
                break;
            case "pet":
                togglePet();
                break;
            case "compact":
                compactChat();
                break;
            case "export":
                exportCurrent(argument);
                break;
            case "import":
                importFromFile(argument);
                break;
            case "update":
                void runUpdate();
                break;
            case "doctor":
                void showDoctor();
                break;
            case "sessions":
                openSettings("sessions");
                break;
            case "exit":
            case "quit":
                exit();
                break;
            default:
                addItem({
                    kind: "notice",
                    text: `Unknown command /${name ?? ""}. Type /help for commands.`,
                });
        }
    }
    function submit() {
        const text = inputRef.current.text.trim();
        if (!text || busyRef.current || permissionRef.current)
            return;
        updateInput("");
        historyPosRef.current = null;
        setScrollRequest(Number.POSITIVE_INFINITY);
        if (text.startsWith("/")) {
            handleCommand(text);
            return;
        }
        historyRef.current.push(text);
        if (historyRef.current.length > 100)
            historyRef.current.shift();
        if (sessionTitleRef.current === "New session") {
            sessionTitleRef.current = deriveTitle(text);
        }
        void runTurn(text);
    }
    function handleSetupComplete(next) {
        configRef.current = next;
        agentRef.current = null;
        pendingHistoryRef.current = null;
        restoredRef.current = true;
        resetLive();
        setConfig(next);
        setSetupProvider(undefined);
        sessionIdRef.current = newSessionId();
        setSessionId(sessionIdRef.current);
        sessionCreatedRef.current = new Date().toISOString();
        sessionTitleRef.current = "New session";
        pinnedRef.current = false;
        messagesRef.current = [];
        setMessages([]);
        resetUsage();
        setScrollRequest(Number.POSITIVE_INFINITY);
        setScreen(setupReturnRef.current);
        setupReturnRef.current = "chat";
    }
    function handleCtrlC() {
        if (busyRef.current) {
            stopCurrent();
            return;
        }
        exit();
    }
    useInput((inputValue, key) => {
        if (inputValue.includes("\x1b[<"))
            return;
        if (key.ctrl && inputValue === "c") {
            handleCtrlC();
            return;
        }
        if (key.ctrl && inputValue === "d") {
            exit();
            return;
        }
        if (key.ctrl && inputValue === "w") {
            openSettings("menu");
            return;
        }
        if (key.pageUp) {
            const step = Math.max(1, viewportHeight - 2);
            setScrollRequest(Math.max(0, scrollTop - step));
            return;
        }
        if (key.pageDown) {
            const step = Math.max(1, viewportHeight - 2);
            const next = scrollTop + step;
            setScrollRequest(next >= maxScrollTop - 1 ? Number.POSITIVE_INFINITY : next);
            return;
        }
        if (permission) {
            if (key.escape) {
                decidePermission("deny");
                stopCurrent();
                return;
            }
            const answer = inputValue.toLowerCase();
            if (answer === "y" || key.return) {
                decidePermission("once");
            }
            else if (answer === "a") {
                decidePermission("always");
            }
            else if (answer === "n") {
                decidePermission("deny");
            }
            return;
        }
        if (question) {
            if (key.escape) {
                answerQuestion("The user cancelled the question.");
                return;
            }
            if (key.upArrow) {
                setQuestionIndex((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow) {
                setQuestionIndex((value) => Math.min(question.options.length - 1, value + 1));
                return;
            }
            if (key.return) {
                const option = question.options[questionIndex];
                if (option)
                    answerQuestion(option.label);
                return;
            }
            const choice = Number.parseInt(inputValue, 10);
            if (Number.isInteger(choice) && choice >= 1 && choice <= question.options.length) {
                const option = question.options[choice - 1];
                if (option)
                    answerQuestion(option.label);
            }
            return;
        }
        if (key.escape) {
            if (busyRef.current)
                stopCurrent();
            return;
        }
        if (key.return) {
            if (key.shift || (key.ctrl && (inputValue === "j" || inputValue === "\n"))) {
                insertText("\n");
            }
            else {
                submit();
            }
            return;
        }
        if (key.ctrl && (inputValue === "j" || inputValue === "\n")) {
            insertText("\n");
            return;
        }
        if (key.upArrow) {
            historyPrev();
            return;
        }
        if (key.downArrow) {
            historyNext();
            return;
        }
        if (key.leftArrow) {
            applyTextEdit((value, position) => ({
                value,
                cursor: Math.max(0, position - 1),
            }));
            return;
        }
        if (key.rightArrow) {
            applyTextEdit((value, position) => ({
                value,
                cursor: Math.min(value.length, position + 1),
            }));
            return;
        }
        if (key.home) {
            applyTextEdit((value) => ({ value, cursor: 0 }));
            return;
        }
        if (key.end) {
            applyTextEdit((value) => ({ value, cursor: value.length }));
            return;
        }
        if ((key.ctrl || key.meta) && key.backspace) {
            applyTextEdit((value, position) => {
                const before = value.slice(0, position);
                const match = /(\s*\S+)\s*$/.exec(before);
                const cut = match ? match[1].length : position;
                return {
                    value: value.slice(0, position - cut) + value.slice(position),
                    cursor: position - cut,
                };
            });
            return;
        }
        if (key.backspace) {
            applyTextEdit((value, position) => {
                if (position === 0)
                    return null;
                return {
                    value: value.slice(0, position - 1) + value.slice(position),
                    cursor: position - 1,
                };
            });
            return;
        }
        if (key.delete) {
            applyTextEdit((value, position) => {
                if (position >= value.length)
                    return null;
                return {
                    value: value.slice(0, position) + value.slice(position + 1),
                    cursor: position,
                };
            });
            return;
        }
        if (key.ctrl && inputValue === "a") {
            applyTextEdit((value) => ({ value, cursor: 0 }));
            return;
        }
        if (key.ctrl && inputValue === "e") {
            applyTextEdit((value) => ({ value, cursor: value.length }));
            return;
        }
        if (key.ctrl && inputValue === "u") {
            applyTextEdit((value, position) => ({
                value: value.slice(position),
                cursor: 0,
            }));
            return;
        }
        if (key.tab || key.ctrl || key.meta)
            return;
        insertText(inputValue);
    }, { isActive: screen === "chat" });
    usePaste((text) => {
        if (permissionRef.current)
            return;
        insertText(text);
    }, { isActive: screen === "chat" });
    useEffect(() => {
        return () => {
            turnRef.current?.controller.abort();
            const pending = permissionRef.current;
            if (pending) {
                permissionRef.current = null;
                pending.resolve("deny");
            }
            if (flushTimerRef.current)
                clearTimeout(flushTimerRef.current);
            persistSession();
        };
    }, []);
    if (screen === "setup") {
        return (_jsx(Onboarding, { initialConfig: config ?? initialConfig, initialProviderId: setupProvider, initialStep: setupProvider ? "auth" : "provider", onComplete: handleSetupComplete, onCancel: config && isConfigUsable(config)
                ? () => {
                    setSetupProvider(undefined);
                    setScreen(setupReturnRef.current);
                    setupReturnRef.current = "chat";
                }
                : undefined }));
    }
    if (screen === "settings" && active && config) {
        return (_jsx(Settings, { active: active, config: config, sessionId: sessionId, initialMode: settingsMode, onChangeModel: (model) => switchModel(model, true), onConnectProvider: (providerId) => openSetup(providerId), onLoadSession: loadSessionById, onNewSession: startNewSession, onDeleteSessions: removeSessions, onTogglePinSessions: togglePins, onClose: () => setScreen("chat") }));
    }
    if (!active) {
        return (_jsxs(Box, { paddingX: 1, children: [_jsx(Text, { bold: true, children: "weocode" }), _jsx(Text, { dimColor: true, children: " \u2014 no configuration. Run `weocode setup`." })] }));
    }
    if (messages.length === 0 && !busy && !permission) {
        return (_jsx(LandingScreen, { active: active, columns: columns, rows: rows, input: input, cursor: cursor, update: updateInfo, pet: petVisible }));
    }
    const activity = stopping
        ? "stopping"
        : live.tool
            ? `running ${live.tool.call.name}`
            : live.text
                ? "writing"
                : live.reasoning
                    ? "thinking"
                    : "thinking";
    const scrollHint = maxScrollTop > 0 ? " · wheel/pgup/pgdn scroll" : "";
    const hints = columns < 72
        ? busy
            ? "esc stop · ctrl+c quit"
            : "enter send · ctrl+w settings"
        : busy
            ? `esc stop · ctrl+c abort${scrollHint}`
            : `enter send · shift+enter newline · ctrl+w settings${scrollHint}`;
    const tokenLabel = usage.input + usage.output > 0
        ? `↑${formatTokens(usage.input)} ↓${formatTokens(usage.output)} · `
        : "";
    const petMood = question
        ? "question"
        : permission
            ? "question"
            : busy
                ? live.tool
                    ? "tool"
                    : live.text
                        ? "writing"
                        : "thinking"
                : planMode
                    ? "plan"
                    : petError
                        ? "error"
                        : "idle";
    return (_jsxs(Box, { flexDirection: "column", height: rows, width: "100%", children: [_jsxs(Box, { paddingX: 2, justifyContent: "space-between", flexShrink: 0, children: [_jsxs(Text, { bold: true, children: ["weocode", planMode ? _jsx(Text, { bold: true, children: " \u00B7 PLAN" }) : null] }), _jsx(Text, { dimColor: true, children: singleLine(cwd, Math.max(12, columns - 16)) })] }), petVisible && rows >= 8 ? (_jsx(Box, { paddingX: 2, flexShrink: 0, children: _jsx(Pet, { mood: petMood, columns: columns }) })) : null, _jsx(Box, { ref: viewportRef, flexGrow: 1, minHeight: 0, overflow: "hidden", contentOffsetY: scrollTop, flexDirection: "column", children: _jsxs(Box, { ref: contentRef, flexDirection: "column", flexShrink: 0, paddingX: 2, children: [messages.length > visibleMessages.length ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: [symbols.ellipsis, " ", messages.length - visibleMessages.length, " earlier messages are hidden"] }) })) : null, visibleMessages.map((item) => (_jsx(ItemView, { item: item }, item.id))), permission ? null : _jsx(LiveArea, { live: live })] }) }), question ? (_jsx(Box, { paddingX: 2, flexShrink: 0, children: _jsx(QuestionPanel, { request: question, index: questionIndex }) })) : null, permission ? (_jsx(Box, { paddingX: 2, flexShrink: 0, children: _jsx(PermissionPanel, { request: permission }) })) : null, busy && !permission ? (_jsxs(Box, { paddingX: 2, flexShrink: 0, children: [_jsx(Spinner, {}), _jsxs(Text, { dimColor: true, children: [" ", activity, "\u2026 "] }), _jsx(Elapsed, { startedAt: turnStartedAt })] })) : null, updateProgress ? (_jsxs(Box, { paddingX: 2, flexShrink: 0, children: [_jsx(Spinner, {}), _jsxs(Text, { dimColor: true, children: [" ", updateProgress] })] })) : null, _jsx(Box, { paddingX: 2, marginTop: permission || busy ? 0 : 1, flexShrink: 0, children: _jsx(InputBox, { value: input, cursor: cursor, placeholder: permission
                        ? "waiting for permission…"
                        : question
                            ? "waiting for your answer…"
                            : busy
                                ? "weocode is working… (esc to stop)"
                                : "Ask weocode to build something…", disabled: Boolean(permission || question) }) }), _jsxs(Box, { paddingX: 2, justifyContent: "space-between", flexShrink: 0, children: [_jsx(Text, { dimColor: true, children: hints }), columns >= 100 ? (_jsxs(Text, { dimColor: true, children: [updateInfo ? (_jsxs(Text, { bold: true, children: [symbols.up, " v", updateInfo.latest, " \u00B7 /update \u00B7", " "] })) : null, tokenLabel, active.providerName, " \u00B7 ", singleLine(active.model, 24), " \u00B7 v", VERSION] })) : (_jsx(Text, { dimColor: true, children: updateInfo ? (_jsxs(Text, { bold: true, children: [symbols.up, " v", updateInfo.latest, " \u00B7 /update"] })) : tokenLabel ? (_jsx(Text, { children: tokenLabel.replace(/ · $/, "") })) : (_jsxs(Text, { children: ["v", VERSION] })) }))] })] }));
}
