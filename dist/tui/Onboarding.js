import { Fragment as _Fragment, jsx as _jsx, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp, useInput, usePaste, useWindowSize } from "ink";
import { PROVIDERS, createConfig, getConfigPath, saveConfig, } from "../config.js";
import { fetchModels } from "../models.js";
import { maskSecret } from "../util.js";
import { Logo } from "./Logo.js";
import { MAX_VISIBLE_LIST, spinnerFrames, symbols } from "./theme.js";
const CUSTOM_MODEL_LABEL = "Custom model…";
function Spinner() {
    const [frame, setFrame] = useState(0);
    useEffect(() => {
        const timer = setInterval(() => setFrame((value) => (value + 1) % spinnerFrames.length), 80);
        return () => clearInterval(timer);
    }, []);
    return _jsx(Text, { dimColor: true, children: spinnerFrames[frame] });
}
function sanitize(text, singleLine) {
    let clean = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
    if (singleLine)
        clean = clean.replace(/\s+/g, " ");
    return clean;
}
function editText(value, cursor, input, key, singleLine) {
    if (key.leftArrow)
        return { value, cursor: Math.max(0, cursor - 1) };
    if (key.rightArrow)
        return { value, cursor: Math.min(value.length, cursor + 1) };
    if (key.home)
        return { value, cursor: 0 };
    if (key.end)
        return { value, cursor: value.length };
    if (key.backspace) {
        if (cursor === 0)
            return null;
        return {
            value: value.slice(0, cursor - 1) + value.slice(cursor),
            cursor: cursor - 1,
        };
    }
    if (key.delete) {
        if (cursor >= value.length)
            return null;
        return { value: value.slice(0, cursor) + value.slice(cursor + 1), cursor };
    }
    if (key.ctrl && input === "u")
        return { value: value.slice(cursor), cursor: 0 };
    if (key.ctrl && input === "a")
        return { value, cursor: 0 };
    if (key.ctrl && input === "e")
        return { value, cursor: value.length };
    if (key.ctrl && input === "w") {
        const before = value.slice(0, cursor);
        const match = /(\s*\S+)\s*$/.exec(before);
        const cut = match ? match[1].length : cursor;
        return { value: value.slice(0, cursor - cut) + value.slice(cursor), cursor: cursor - cut };
    }
    if (key.ctrl || key.meta || key.tab || key.return || key.escape)
        return null;
    const clean = sanitize(input, singleLine);
    if (!clean)
        return null;
    return {
        value: value.slice(0, cursor) + clean + value.slice(cursor),
        cursor: cursor + clean.length,
    };
}
function windowStart(count, index) {
    if (count <= MAX_VISIBLE_LIST)
        return 0;
    const half = Math.floor(MAX_VISIBLE_LIST / 2);
    return Math.min(Math.max(0, index - half), count - MAX_VISIBLE_LIST);
}
function FieldValue({ value, cursor, focused, masked, }) {
    if (value.length === 0) {
        return focused ? _jsx(Text, { inverse: true, children: " " }) : _jsx(Text, { dimColor: true, children: "(not set)" });
    }
    if (!focused) {
        return _jsx(Text, { children: masked ? "•".repeat(value.length) : value });
    }
    const display = (text) => (masked ? "•".repeat(text.length) : text);
    const at = value[cursor] ?? " ";
    return (_jsxs(_Fragment, { children: [_jsx(Text, { children: display(value.slice(0, cursor)) }), _jsx(Text, { inverse: true, children: masked ? "•" : at }), _jsx(Text, { children: display(value.slice(cursor + 1)) })] }));
}
export function Onboarding({ initialConfig, initialProviderId, initialStep = "provider", onComplete, onCancel, }) {
    const { exit } = useApp();
    const { columns, rows } = useWindowSize();
    const initialProviderId2 = initialProviderId ?? initialConfig?.provider ?? "deepseek";
    const initialProviderIndex = Math.max(0, PROVIDERS.findIndex((provider) => provider.id === initialProviderId2));
    const initialPreset = PROVIDERS[initialProviderIndex];
    const initialSettings = initialConfig?.providers[initialPreset.id] ?? {};
    const [step, setStep] = useState(initialStep);
    const [selected, setSelected] = useState(initialProviderIndex);
    const [keyValue, setKeyValue] = useState(initialSettings.apiKey ?? "");
    const [baseValue, setBaseValue] = useState(initialSettings.baseURL ?? initialPreset.baseURL);
    const [modelValue, setModelValue] = useState(initialSettings.model ?? initialPreset.models[0] ?? "");
    const [modelInput, setModelInput] = useState("");
    const [modelIndex, setModelIndex] = useState(0);
    const [focus, setFocus] = useState(initialPreset.custom ? "base" : "key");
    const [cursor, setCursor] = useState(0);
    const [error, setError] = useState("");
    const [remoteModels, setRemoteModels] = useState(null);
    const [modelStatus, setModelStatus] = useState("ready");
    const [modelError, setModelError] = useState("");
    const [filter, setFilter] = useState("");
    const [retry, setRetry] = useState(0);
    const fetchSeq = useRef(0);
    const preset = PROVIDERS[selected];
    const fields = preset.custom
        ? ["base", "key"]
        : preset.id === "ollama"
            ? ["base"]
            : ["key"];
    const effectiveFocus = fields.includes(focus) ? focus : fields[0];
    const activeValue = effectiveFocus === "base" ? baseValue : keyValue;
    const rule = "─".repeat(Math.max(24, Math.min(columns - 6, 64)));
    const showDescriptions = columns >= 80;
    const envBase = process.env.WEOCODE_BASE_URL?.trim();
    const envProvider = process.env.WEOCODE_PROVIDER?.trim();
    const configuredBase = (baseValue.trim() || preset.baseURL).trim();
    const fetchBase = envBase && (!envProvider || envProvider === preset.id) ? envBase : configuredBase;
    let host = fetchBase;
    try {
        host = new URL(fetchBase).host;
    }
    catch {
        // keep the raw value
    }
    const availableModels = remoteModels && remoteModels.length > 0 ? remoteModels : preset.models;
    const modelOptions = useMemo(() => {
        const list = [...availableModels];
        if (modelValue && !list.includes(modelValue))
            list.unshift(modelValue);
        return [...list, CUSTOM_MODEL_LABEL];
    }, [availableModels, modelValue]);
    const visibleModels = useMemo(() => {
        const needle = filter.trim().toLowerCase();
        if (!needle)
            return modelOptions;
        return modelOptions.filter((option) => option === CUSTOM_MODEL_LABEL || option.toLowerCase().includes(needle));
    }, [modelOptions, filter]);
    const hasModelMatch = visibleModels.some((option) => option !== CUSTOM_MODEL_LABEL);
    useEffect(() => {
        if (step !== "model")
            return;
        const seq = ++fetchSeq.current;
        const controller = new AbortController();
        setModelStatus("loading");
        setModelError("");
        setRemoteModels(null);
        const envKey = process.env.WEOCODE_API_KEY;
        const apiKey = (envKey && (!envProvider || envProvider === preset.id) ? envKey : keyValue).trim();
        const load = async () => {
            try {
                const models = await fetchModels({
                    api: preset.api,
                    baseURL: fetchBase,
                    apiKey,
                    providerId: preset.id,
                    signal: controller.signal,
                });
                if (seq !== fetchSeq.current)
                    return;
                const ids = models.map((model) => model.id);
                setRemoteModels(ids);
                setModelStatus("ready");
                const index = ids.indexOf(modelValue);
                setModelIndex(index >= 0 ? index : 0);
            }
            catch (fetchError) {
                if (seq !== fetchSeq.current || controller.signal.aborted)
                    return;
                setRemoteModels(null);
                setModelStatus("error");
                setModelError(fetchError instanceof Error ? fetchError.message : String(fetchError));
                const index = preset.models.indexOf(modelValue);
                setModelIndex(index >= 0 ? index : 0);
            }
        };
        void load();
        return () => controller.abort();
    }, [step, selected, retry]);
    useEffect(() => {
        setModelIndex(0);
    }, [filter]);
    function cancel() {
        if (onCancel)
            onCancel();
        else
            exit();
    }
    function loadProvider(index) {
        const next = PROVIDERS[index];
        const stored = initialConfig?.providers[next.id] ?? {};
        const nextKey = stored.apiKey ?? "";
        const nextBase = stored.baseURL ?? next.baseURL;
        const nextModel = stored.model ?? next.models[0] ?? "";
        const nextFields = next.custom
            ? ["base", "key"]
            : next.id === "ollama"
                ? ["base"]
                : ["key"];
        const nextFocus = nextFields[0];
        setSelected(index);
        setKeyValue(nextKey);
        setBaseValue(nextBase);
        setModelValue(nextModel);
        setFocus(nextFocus);
        setCursor((nextFocus === "base" ? nextBase : nextKey).length);
        setError("");
        setRemoteModels(null);
        setModelStatus("ready");
        setModelError("");
        setFilter("");
        setStep("auth");
    }
    function setActiveValue(value) {
        if (effectiveFocus === "base")
            setBaseValue(value);
        else
            setKeyValue(value);
    }
    function applyEdit(result) {
        if (!result)
            return;
        if (step === "customModel") {
            setModelInput(result.value);
        }
        else {
            setActiveValue(result.value);
        }
        setCursor(result.cursor);
        if (error)
            setError("");
    }
    function continueFromAuth() {
        const key = keyValue.trim();
        const base = (baseValue.trim() || preset.baseURL).trim();
        if (preset.custom || preset.id === "ollama") {
            if (!/^https?:\/\//i.test(base)) {
                setError("Endpoint must start with http:// or https://");
                return;
            }
        }
        if (!preset.keyOptional && !key) {
            setError("An API key is required. Paste the key from your provider.");
            return;
        }
        setError("");
        setFilter("");
        setModelIndex(0);
        setStep("model");
    }
    function chooseModel() {
        const option = visibleModels[modelIndex];
        if (!option || option === CUSTOM_MODEL_LABEL) {
            const seed = filter.trim() || (availableModels.includes(modelValue) ? "" : modelValue);
            setModelInput(seed);
            setCursor(seed.length);
            setError("");
            setStep("customModel");
            return;
        }
        setModelValue(option);
        setError("");
        setStep("confirm");
    }
    function continueFromCustomModel() {
        const value = modelInput.trim();
        if (!value) {
            setError("Enter a model name.");
            return;
        }
        setModelValue(value);
        setError("");
        setStep("confirm");
    }
    function save() {
        const model = modelValue.trim();
        if (!model) {
            setError("Choose a model first.");
            return;
        }
        const base = (baseValue.trim() || preset.baseURL).trim();
        const config = createConfig(preset.id, {
            ...(keyValue.trim() ? { apiKey: keyValue.trim() } : {}),
            baseURL: base,
            model,
        }, initialConfig);
        try {
            saveConfig(config);
            onComplete(config);
        }
        catch (saveError) {
            setError(`Could not save config: ${saveError.message}`);
        }
    }
    function back() {
        setError("");
        if (step === "auth") {
            setStep("provider");
        }
        else if (step === "model") {
            setFilter("");
            setStep("auth");
        }
        else if (step === "customModel") {
            setStep("model");
        }
        else if (step === "confirm") {
            setStep("model");
        }
    }
    useInput((input, key) => {
        if (key.ctrl && input === "c") {
            cancel();
            return;
        }
        if (step === "provider") {
            if (key.upArrow || input === "k") {
                setSelected((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow || input === "j") {
                setSelected((value) => Math.min(PROVIDERS.length - 1, value + 1));
                return;
            }
            if (key.return) {
                loadProvider(selected);
                return;
            }
            if (key.escape && onCancel) {
                cancel();
                return;
            }
            return;
        }
        if (step === "model") {
            if (key.upArrow) {
                setModelIndex((value) => Math.max(0, value - 1));
                return;
            }
            if (key.downArrow) {
                setModelIndex((value) => Math.min(visibleModels.length - 1, value + 1));
                return;
            }
            if (key.return) {
                chooseModel();
                return;
            }
            if (key.escape) {
                back();
                return;
            }
            if (key.ctrl && input === "r") {
                setRetry((value) => value + 1);
                return;
            }
            if (key.backspace) {
                if (filter)
                    setFilter((value) => value.slice(0, -1));
                return;
            }
            if (key.ctrl || key.meta || key.tab || key.delete)
                return;
            const clean = sanitize(input, true).trim();
            if (clean)
                setFilter((value) => value + clean);
            return;
        }
        if (step === "confirm") {
            if (key.return) {
                save();
                return;
            }
            if (key.escape) {
                back();
                return;
            }
            return;
        }
        if (step === "customModel") {
            if (key.return) {
                continueFromCustomModel();
                return;
            }
            if (key.escape) {
                back();
                return;
            }
            applyEdit(editText(modelInput, cursor, input, key, true));
            return;
        }
        // auth
        if (key.escape) {
            back();
            return;
        }
        if (key.return) {
            continueFromAuth();
            return;
        }
        if (key.tab && fields.length > 1) {
            const index = fields.indexOf(effectiveFocus);
            const nextFocus = fields[(index + 1) % fields.length];
            setFocus(nextFocus);
            setCursor((nextFocus === "base" ? baseValue : keyValue).length);
            setError("");
            return;
        }
        applyEdit(editText(activeValue, cursor, input, key, true));
    }, { isActive: true });
    usePaste((text) => {
        if (step === "model") {
            const clean = sanitize(text, true).trim();
            if (clean)
                setFilter((value) => value + clean);
            return;
        }
        if (step !== "auth" && step !== "customModel")
            return;
        const value = step === "customModel" ? modelInput : activeValue;
        const clean = sanitize(text, true);
        const next = value.slice(0, cursor) + clean + value.slice(cursor);
        if (step === "customModel")
            setModelInput(next);
        else
            setActiveValue(next);
        setCursor(cursor + clean.length);
    });
    const start = windowStart(step === "model" ? visibleModels.length : PROVIDERS.length, step === "model" ? modelIndex : selected);
    return (_jsxs(Box, { flexDirection: "column", minHeight: rows, paddingX: 1, paddingY: 1, children: [_jsxs(Box, { flexDirection: "column", children: [_jsx(Logo, { width: columns, compact: true }), _jsx(Text, { dimColor: true, children: "terminal coding agent" }), _jsx(Text, { dimColor: true, children: rule })] }), step === "provider" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Choose a provider" }), _jsx(Text, { dimColor: true, children: "Bring your own API key. You can change this later with /setup." }), _jsx(Box, { flexDirection: "column", marginTop: 1, children: PROVIDERS.slice(start, start + MAX_VISIBLE_LIST).map((provider, index) => {
                            const absolute = start + index;
                            const isSelected = absolute === selected;
                            return (_jsxs(Text, { wrap: "truncate-end", children: [_jsxs(Text, { bold: isSelected, dimColor: !isSelected, children: [isSelected ? `${symbols.pointer} ` : "  ", provider.name.padEnd(18)] }), showDescriptions ? _jsx(Text, { dimColor: true, children: provider.description }) : null] }, provider.id));
                        }) }), start > 0 ? (_jsxs(Text, { dimColor: true, children: [symbols.up, " more"] })) : null, start + MAX_VISIBLE_LIST < PROVIDERS.length ? (_jsxs(Text, { dimColor: true, children: [symbols.down, " more"] })) : null, _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 enter continue"] })] })) : null, step === "auth" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsxs(Text, { bold: true, children: ["Connect ", preset.name] }), _jsx(Text, { dimColor: true, children: preset.custom
                            ? "Point weocode at any OpenAI-compatible endpoint."
                            : preset.id === "ollama"
                                ? "Make sure Ollama is running, then pick a local model."
                                : "Your key is stored locally and sent only to this provider." }), fields.includes("base") ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { dimColor: true, children: "Endpoint" }), _jsxs(Text, { wrap: "wrap", children: [_jsx(Text, { dimColor: true, children: effectiveFocus === "base" ? `${symbols.pointer} ` : "  " }), _jsx(FieldValue, { value: baseValue, cursor: cursor, focused: effectiveFocus === "base", masked: false })] })] })) : null, fields.includes("key") ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsxs(Text, { dimColor: true, children: ["API key", preset.keyOptional ? " (optional)" : ""] }), _jsxs(Text, { wrap: "wrap", children: [_jsx(Text, { dimColor: true, children: effectiveFocus === "key" ? `${symbols.pointer} ` : "  " }), _jsx(FieldValue, { value: keyValue, cursor: cursor, focused: effectiveFocus === "key", masked: true })] })] })) : null, preset.keyUrl ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: ["Get a key: ", preset.keyUrl] }) })) : null, error ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.fail, " ", error] }) })) : null, _jsx(Box, { marginTop: 1, children: _jsxs(Text, { dimColor: true, children: ["enter continue", fields.length > 1 ? " · tab switch" : "", " \u00B7 esc back"] }) })] })) : null, step === "model" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Choose a model" }), _jsxs(Text, { dimColor: true, children: [preset.name, " \u00B7 pick one or type to filter"] }), _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [modelStatus === "loading" ? (_jsxs(Text, { dimColor: true, children: [_jsx(Spinner, {}), " fetching models from ", host, "\u2026"] })) : null, modelStatus === "ready" && remoteModels && remoteModels.length > 0 ? (_jsxs(Text, { dimColor: true, children: [remoteModels.length, " ", remoteModels.length === 1 ? "model" : "models", " from ", host] })) : null, modelStatus === "ready" && remoteModels && remoteModels.length === 0 ? (_jsxs(Text, { dimColor: true, wrap: "wrap", children: [symbols.warning, " The endpoint returned no models.", preset.models.length > 0
                                        ? " Showing built-in suggestions."
                                        : " Enter a model name manually."] })) : null, modelStatus === "error" ? (_jsxs(Box, { flexDirection: "column", children: [_jsxs(Text, { dimColor: true, wrap: "wrap", children: [symbols.warning, " Could not load models from ", host] }), _jsx(Text, { dimColor: true, wrap: "wrap", children: modelError }), _jsxs(Text, { dimColor: true, wrap: "wrap", children: [preset.models.length > 0
                                                ? "Using built-in suggestions. "
                                                : "Enter a model name manually. ", "ctrl+r retry"] })] })) : null, filter ? (_jsxs(Text, { dimColor: true, children: ["filter: ", _jsx(Text, { bold: true, children: filter })] })) : null, filter && !hasModelMatch ? (_jsxs(Text, { dimColor: true, wrap: "wrap", children: ["No matches. Press enter to use \u201C", filter, "\u201D as the model name."] })) : null] }), _jsx(Box, { flexDirection: "column", marginTop: 1, children: visibleModels.slice(start, start + MAX_VISIBLE_LIST).map((option, index) => {
                            const absolute = start + index;
                            const isSelected = absolute === modelIndex;
                            return (_jsx(Text, { dimColor: !isSelected, children: _jsxs(Text, { bold: isSelected, children: [isSelected ? `${symbols.pointer} ` : "  ", option] }) }, option));
                        }) }), _jsxs(Text, { dimColor: true, children: [symbols.up, symbols.down, " move \u00B7 type to filter \u00B7 enter select \u00B7 esc back"] })] })) : null, step === "customModel" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Custom model" }), _jsx(Text, { dimColor: true, children: "Enter the exact model name your endpoint expects." }), _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { dimColor: true, children: "Model" }), _jsxs(Text, { wrap: "wrap", children: [_jsxs(Text, { dimColor: true, children: [symbols.pointer, " "] }), _jsx(FieldValue, { value: modelInput, cursor: cursor, focused: true, masked: false })] })] }), error ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.fail, " ", error] }) })) : null, _jsx(Box, { marginTop: 1, children: _jsx(Text, { dimColor: true, children: "enter continue \u00B7 esc back" }) })] })) : null, step === "confirm" ? (_jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsx(Text, { bold: true, children: "Ready to code" }), _jsxs(Box, { flexDirection: "column", marginTop: 1, children: [_jsxs(Text, { children: [_jsx(Text, { dimColor: true, children: "provider  " }), preset.name] }), _jsxs(Text, { children: [_jsx(Text, { dimColor: true, children: "model     " }), modelValue] }), _jsxs(Text, { wrap: "wrap", children: [_jsx(Text, { dimColor: true, children: "endpoint  " }), (baseValue.trim() || preset.baseURL)] }), _jsxs(Text, { children: [_jsx(Text, { dimColor: true, children: "api key   " }), keyValue ? maskSecret(keyValue) : "(not set)"] }), _jsxs(Text, { wrap: "wrap", children: [_jsx(Text, { dimColor: true, children: "config    " }), getConfigPath()] })] }), error ? (_jsx(Box, { marginTop: 1, children: _jsxs(Text, { bold: true, children: [symbols.fail, " ", error] }) })) : null, _jsx(Box, { marginTop: 1, children: _jsx(Text, { dimColor: true, children: "enter save and start \u00B7 esc back \u00B7 ctrl+c quit" }) })] })) : null] }));
}
