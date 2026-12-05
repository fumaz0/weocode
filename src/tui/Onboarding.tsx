import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useApp, useInput, usePaste, useWindowSize, type Key } from "ink";
import {
  PROVIDERS,
  createConfig,
  getConfigPath,
  saveConfig,
  type Config,
  type ProviderPreset,
} from "../config.js";
import { fetchModels } from "../models.js";
import { maskSecret } from "../util.js";
import { Logo } from "./Logo.js";
import { MAX_VISIBLE_LIST, spinnerFrames, symbols } from "./theme.js";

type Step = "provider" | "auth" | "model" | "customModel" | "confirm";
type Field = "key" | "base";

export interface OnboardingProps {
  initialConfig: Config | null;
  /** Preselect a provider and optionally jump straight to its credentials step. */
  initialProviderId?: string;
  initialStep?: "provider" | "auth";
  onComplete: (config: Config) => void;
  onCancel?: () => void;
}

const CUSTOM_MODEL_LABEL = "Custom model…";

function Spinner() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFrame((value) => (value + 1) % spinnerFrames.length), 80);
    return () => clearInterval(timer);
  }, []);
  return <Text dimColor>{spinnerFrames[frame]}</Text>;
}

function sanitize(text: string, singleLine: boolean): string {
  let clean = text.replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
  if (singleLine) clean = clean.replace(/\s+/g, " ");
  return clean;
}

interface EditResult {
  value: string;
  cursor: number;
}

function editText(
  value: string,
  cursor: number,
  input: string,
  key: Key,
  singleLine: boolean,
): EditResult | null {
  if (key.leftArrow) return { value, cursor: Math.max(0, cursor - 1) };
  if (key.rightArrow) return { value, cursor: Math.min(value.length, cursor + 1) };
  if (key.home) return { value, cursor: 0 };
  if (key.end) return { value, cursor: value.length };
  if (key.backspace) {
    if (cursor === 0) return null;
    return {
      value: value.slice(0, cursor - 1) + value.slice(cursor),
      cursor: cursor - 1,
    };
  }
  if (key.delete) {
    if (cursor >= value.length) return null;
    return { value: value.slice(0, cursor) + value.slice(cursor + 1), cursor };
  }
  if (key.ctrl && input === "u") return { value: value.slice(cursor), cursor: 0 };
  if (key.ctrl && input === "a") return { value, cursor: 0 };
  if (key.ctrl && input === "e") return { value, cursor: value.length };
  if (key.ctrl && input === "w") {
    const before = value.slice(0, cursor);
    const match = /(\s*\S+)\s*$/.exec(before);
    const cut = match ? match[1]!.length : cursor;
    return { value: value.slice(0, cursor - cut) + value.slice(cursor), cursor: cursor - cut };
  }
  if (key.ctrl || key.meta || key.tab || key.return || key.escape) return null;
  const clean = sanitize(input, singleLine);
  if (!clean) return null;
  return {
    value: value.slice(0, cursor) + clean + value.slice(cursor),
    cursor: cursor + clean.length,
  };
}

function windowStart(count: number, index: number): number {
  if (count <= MAX_VISIBLE_LIST) return 0;
  const half = Math.floor(MAX_VISIBLE_LIST / 2);
  return Math.min(Math.max(0, index - half), count - MAX_VISIBLE_LIST);
}

function FieldValue({
  value,
  cursor,
  focused,
  masked,
}: {
  value: string;
  cursor: number;
  focused: boolean;
  masked: boolean;
}) {
  if (value.length === 0) {
    return focused ? <Text inverse> </Text> : <Text dimColor>(not set)</Text>;
  }
  if (!focused) {
    return <Text>{masked ? "•".repeat(value.length) : value}</Text>;
  }
  const display = (text: string): string => (masked ? "•".repeat(text.length) : text);
  const at = value[cursor] ?? " ";
  return (
    <>
      <Text>{display(value.slice(0, cursor))}</Text>
      <Text inverse>{masked ? "•" : at}</Text>
      <Text>{display(value.slice(cursor + 1))}</Text>
    </>
  );
}

export function Onboarding({
  initialConfig,
  initialProviderId,
  initialStep = "provider",
  onComplete,
  onCancel,
}: OnboardingProps) {
  const { exit } = useApp();
  const { columns, rows } = useWindowSize();

  const initialProviderId2 = initialProviderId ?? initialConfig?.provider ?? "deepseek";
  const initialProviderIndex = Math.max(
    0,
    PROVIDERS.findIndex((provider) => provider.id === initialProviderId2),
  );
  const initialPreset = PROVIDERS[initialProviderIndex]!;
  const initialSettings = initialConfig?.providers[initialPreset.id] ?? {};

  const [step, setStep] = useState<Step>(initialStep);
  const [selected, setSelected] = useState(initialProviderIndex);
  const [keyValue, setKeyValue] = useState(initialSettings.apiKey ?? "");
  const [baseValue, setBaseValue] = useState(initialSettings.baseURL ?? initialPreset.baseURL);
  const [modelValue, setModelValue] = useState(
    initialSettings.model ?? initialPreset.models[0] ?? "",
  );
  const [modelInput, setModelInput] = useState("");
  const [modelIndex, setModelIndex] = useState(0);
  const [focus, setFocus] = useState<Field>(initialPreset.custom ? "base" : "key");
  const [cursor, setCursor] = useState(0);
  const [error, setError] = useState("");
  const [remoteModels, setRemoteModels] = useState<string[] | null>(null);
  const [modelStatus, setModelStatus] = useState<"loading" | "ready" | "error">("ready");
  const [modelError, setModelError] = useState("");
  const [filter, setFilter] = useState("");
  const [retry, setRetry] = useState(0);
  const fetchSeq = useRef(0);

  const preset: ProviderPreset = PROVIDERS[selected]!;
  const fields: Field[] = preset.custom
    ? ["base", "key"]
    : preset.id === "ollama"
      ? ["base"]
      : ["key"];
  const effectiveFocus: Field = fields.includes(focus) ? focus : fields[0]!;
  const activeValue = effectiveFocus === "base" ? baseValue : keyValue;

  const rule = "─".repeat(Math.max(24, Math.min(columns - 6, 64)));
  const showDescriptions = columns >= 80;

  const envBase = process.env.WEOCODE_BASE_URL?.trim();
  const envProvider = process.env.WEOCODE_PROVIDER?.trim();
  const configuredBase = (baseValue.trim() || preset.baseURL).trim();
  const fetchBase =
    envBase && (!envProvider || envProvider === preset.id) ? envBase : configuredBase;
  let host = fetchBase;
  try {
    host = new URL(fetchBase).host;
  } catch {
    // keep the raw value
  }

  const availableModels = remoteModels && remoteModels.length > 0 ? remoteModels : preset.models;
  const modelOptions = useMemo(() => {
    const list = [...availableModels];
    if (modelValue && !list.includes(modelValue)) list.unshift(modelValue);
    return [...list, CUSTOM_MODEL_LABEL];
  }, [availableModels, modelValue]);
  const visibleModels = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return modelOptions;
    return modelOptions.filter(
      (option) => option === CUSTOM_MODEL_LABEL || option.toLowerCase().includes(needle),
    );
  }, [modelOptions, filter]);
  const hasModelMatch = visibleModels.some((option) => option !== CUSTOM_MODEL_LABEL);

  useEffect(() => {
    if (step !== "model") return;
    const seq = ++fetchSeq.current;
    const controller = new AbortController();
    setModelStatus("loading");
    setModelError("");
    setRemoteModels(null);

    const envKey = process.env.WEOCODE_API_KEY;
    const apiKey = (
      envKey && (!envProvider || envProvider === preset.id) ? envKey : keyValue
    ).trim();

    const load = async (): Promise<void> => {
      try {
        const models = await fetchModels({
          api: preset.api,
          baseURL: fetchBase,
          apiKey,
          providerId: preset.id,
          signal: controller.signal,
        });
        if (seq !== fetchSeq.current) return;
        const ids = models.map((model) => model.id);
        setRemoteModels(ids);
        setModelStatus("ready");
        const index = ids.indexOf(modelValue);
        setModelIndex(index >= 0 ? index : 0);
      } catch (fetchError) {
        if (seq !== fetchSeq.current || controller.signal.aborted) return;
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

  function cancel(): void {
    if (onCancel) onCancel();
    else exit();
  }

  function loadProvider(index: number): void {
    const next = PROVIDERS[index]!;
    const stored = initialConfig?.providers[next.id] ?? {};
    const nextKey = stored.apiKey ?? "";
    const nextBase = stored.baseURL ?? next.baseURL;
    const nextModel = stored.model ?? next.models[0] ?? "";
    const nextFields: Field[] = next.custom
      ? ["base", "key"]
      : next.id === "ollama"
        ? ["base"]
        : ["key"];
    const nextFocus = nextFields[0]!;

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

  function setActiveValue(value: string): void {
    if (effectiveFocus === "base") setBaseValue(value);
    else setKeyValue(value);
  }

  function applyEdit(result: EditResult | null): void {
    if (!result) return;
    if (step === "customModel") {
      setModelInput(result.value);
    } else {
      setActiveValue(result.value);
    }
    setCursor(result.cursor);
    if (error) setError("");
  }

  function continueFromAuth(): void {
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

  function chooseModel(): void {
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

  function continueFromCustomModel(): void {
    const value = modelInput.trim();
    if (!value) {
      setError("Enter a model name.");
      return;
    }
    setModelValue(value);
    setError("");
    setStep("confirm");
  }

  function save(): void {
    const model = modelValue.trim();
    if (!model) {
      setError("Choose a model first.");
      return;
    }
    const base = (baseValue.trim() || preset.baseURL).trim();
    const config = createConfig(
      preset.id,
      {
        ...(keyValue.trim() ? { apiKey: keyValue.trim() } : {}),
        baseURL: base,
        model,
      },
      initialConfig,
    );
    try {
      saveConfig(config);
      onComplete(config);
    } catch (saveError) {
      setError(`Could not save config: ${(saveError as Error).message}`);
    }
  }

  function back(): void {
    setError("");
    if (step === "auth") {
      setStep("provider");
    } else if (step === "model") {
      setFilter("");
      setStep("auth");
    } else if (step === "customModel") {
      setStep("model");
    } else if (step === "confirm") {
      setStep("model");
    }
  }

  useInput(
    (input, key) => {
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
          if (filter) setFilter((value) => value.slice(0, -1));
          return;
        }
        if (key.ctrl || key.meta || key.tab || key.delete) return;
        const clean = sanitize(input, true).trim();
        if (clean) setFilter((value) => value + clean);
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
        const nextFocus = fields[(index + 1) % fields.length]!;
        setFocus(nextFocus);
        setCursor((nextFocus === "base" ? baseValue : keyValue).length);
        setError("");
        return;
      }
      applyEdit(editText(activeValue, cursor, input, key, true));
    },
    { isActive: true },
  );

  usePaste((text) => {
    if (step === "model") {
      const clean = sanitize(text, true).trim();
      if (clean) setFilter((value) => value + clean);
      return;
    }
    if (step !== "auth" && step !== "customModel") return;
    const value = step === "customModel" ? modelInput : activeValue;
    const clean = sanitize(text, true);
    const next = value.slice(0, cursor) + clean + value.slice(cursor);
    if (step === "customModel") setModelInput(next);
    else setActiveValue(next);
    setCursor(cursor + clean.length);
  });

  const start = windowStart(
    step === "model" ? visibleModels.length : PROVIDERS.length,
    step === "model" ? modelIndex : selected,
  );

  return (
    <Box flexDirection="column" minHeight={rows} paddingX={1} paddingY={1}>
      <Box flexDirection="column">
        <Logo width={columns} compact />
        <Text dimColor>terminal coding agent</Text>
        <Text dimColor>{rule}</Text>
      </Box>

      {step === "provider" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Choose a provider</Text>
          <Text dimColor>Bring your own API key. You can change this later with /setup.</Text>
          <Box flexDirection="column" marginTop={1}>
            {PROVIDERS.slice(start, start + MAX_VISIBLE_LIST).map((provider, index) => {
              const absolute = start + index;
              const isSelected = absolute === selected;
              return (
                <Text key={provider.id} wrap="truncate-end">
                  <Text bold={isSelected} dimColor={!isSelected}>
                    {isSelected ? `${symbols.pointer} ` : "  "}
                    {provider.name.padEnd(18)}
                  </Text>
                  {showDescriptions ? <Text dimColor>{provider.description}</Text> : null}
                </Text>
              );
            })}
          </Box>
          {start > 0 ? (
            <Text dimColor>
              {symbols.up} more
            </Text>
          ) : null}
          {start + MAX_VISIBLE_LIST < PROVIDERS.length ? (
            <Text dimColor>
              {symbols.down} more
            </Text>
          ) : null}
          <Text dimColor>
            {symbols.up}
            {symbols.down} move · enter continue
          </Text>
        </Box>
      ) : null}

      {step === "auth" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Connect {preset.name}</Text>
          <Text dimColor>
            {preset.custom
              ? "Point weocode at any OpenAI-compatible endpoint."
              : preset.id === "ollama"
                ? "Make sure Ollama is running, then pick a local model."
                : "Your key is stored locally and sent only to this provider."}
          </Text>

          {fields.includes("base") ? (
            <Box flexDirection="column" marginTop={1}>
              <Text dimColor>Endpoint</Text>
              <Text wrap="wrap">
                <Text dimColor>{effectiveFocus === "base" ? `${symbols.pointer} ` : "  "}</Text>
                <FieldValue
                  value={baseValue}
                  cursor={cursor}
                  focused={effectiveFocus === "base"}
                  masked={false}
                />
              </Text>
            </Box>
          ) : null}

          {fields.includes("key") ? (
            <Box flexDirection="column" marginTop={1}>
              <Text dimColor>
                API key{preset.keyOptional ? " (optional)" : ""}
              </Text>
              <Text wrap="wrap">
                <Text dimColor>{effectiveFocus === "key" ? `${symbols.pointer} ` : "  "}</Text>
                <FieldValue
                  value={keyValue}
                  cursor={cursor}
                  focused={effectiveFocus === "key"}
                  masked
                />
              </Text>
            </Box>
          ) : null}

          {preset.keyUrl ? (
            <Box marginTop={1}>
              <Text dimColor>
                Get a key: {preset.keyUrl}
              </Text>
            </Box>
          ) : null}

          {error ? (
            <Box marginTop={1}>
              <Text bold>
                {symbols.fail} {error}
              </Text>
            </Box>
          ) : null}

          <Box marginTop={1}>
            <Text dimColor>
              enter continue
              {fields.length > 1 ? " · tab switch" : ""} · esc back
            </Text>
          </Box>
        </Box>
      ) : null}

      {step === "model" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Choose a model</Text>
          <Text dimColor>{preset.name} · pick one or type to filter</Text>
          <Box flexDirection="column" marginTop={1}>
            {modelStatus === "loading" ? (
              <Text dimColor>
                <Spinner /> fetching models from {host}…
              </Text>
            ) : null}
            {modelStatus === "ready" && remoteModels && remoteModels.length > 0 ? (
              <Text dimColor>
                {remoteModels.length} {remoteModels.length === 1 ? "model" : "models"} from {host}
              </Text>
            ) : null}
            {modelStatus === "ready" && remoteModels && remoteModels.length === 0 ? (
              <Text dimColor wrap="wrap">
                {symbols.warning} The endpoint returned no models.
                {preset.models.length > 0
                  ? " Showing built-in suggestions."
                  : " Enter a model name manually."}
              </Text>
            ) : null}
            {modelStatus === "error" ? (
              <Box flexDirection="column">
                <Text dimColor wrap="wrap">
                  {symbols.warning} Could not load models from {host}
                </Text>
                <Text dimColor wrap="wrap">
                  {modelError}
                </Text>
                <Text dimColor wrap="wrap">
                  {preset.models.length > 0
                    ? "Using built-in suggestions. "
                    : "Enter a model name manually. "}
                  ctrl+r retry
                </Text>
              </Box>
            ) : null}
            {filter ? (
              <Text dimColor>
                filter: <Text bold>{filter}</Text>
              </Text>
            ) : null}
            {filter && !hasModelMatch ? (
              <Text dimColor wrap="wrap">
                No matches. Press enter to use “{filter}” as the model name.
              </Text>
            ) : null}
          </Box>
          <Box flexDirection="column" marginTop={1}>
            {visibleModels.slice(start, start + MAX_VISIBLE_LIST).map((option, index) => {
              const absolute = start + index;
              const isSelected = absolute === modelIndex;
              return (
                <Text key={option} dimColor={!isSelected}>
                  <Text bold={isSelected}>
                    {isSelected ? `${symbols.pointer} ` : "  "}
                    {option}
                  </Text>
                </Text>
              );
            })}
          </Box>
          <Text dimColor>
            {symbols.up}
            {symbols.down} move · type to filter · enter select · esc back
          </Text>
        </Box>
      ) : null}

      {step === "customModel" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Custom model</Text>
          <Text dimColor>Enter the exact model name your endpoint expects.</Text>
          <Box flexDirection="column" marginTop={1}>
            <Text dimColor>Model</Text>
            <Text wrap="wrap">
              <Text dimColor>{symbols.pointer} </Text>
              <FieldValue
                value={modelInput}
                cursor={cursor}
                focused
                masked={false}
              />
            </Text>
          </Box>
          {error ? (
            <Box marginTop={1}>
              <Text bold>
                {symbols.fail} {error}
              </Text>
            </Box>
          ) : null}
          <Box marginTop={1}>
            <Text dimColor>enter continue · esc back</Text>
          </Box>
        </Box>
      ) : null}

      {step === "confirm" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Ready to code</Text>
          <Box flexDirection="column" marginTop={1}>
            <Text>
              <Text dimColor>provider  </Text>
              {preset.name}
            </Text>
            <Text>
              <Text dimColor>model     </Text>
              {modelValue}
            </Text>
            <Text wrap="wrap">
              <Text dimColor>endpoint  </Text>
              {(baseValue.trim() || preset.baseURL)}
            </Text>
            <Text>
              <Text dimColor>api key   </Text>
              {keyValue ? maskSecret(keyValue) : "(not set)"}
            </Text>
            <Text wrap="wrap">
              <Text dimColor>config    </Text>
              {getConfigPath()}
            </Text>
          </Box>
          {error ? (
            <Box marginTop={1}>
              <Text bold>
                {symbols.fail} {error}
              </Text>
            </Box>
          ) : null}
          <Box marginTop={1}>
            <Text dimColor>enter save and start · esc back · ctrl+c quit</Text>
          </Box>
        </Box>
      ) : null}
    </Box>
  );
}
