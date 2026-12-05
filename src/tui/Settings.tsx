import React, { useEffect, useMemo, useRef, useState } from "react";
import { Box, Text, useInput, useWindowSize } from "ink";
import { PROVIDERS, type ActiveConfig, type Config } from "../config.js";
import { fetchModels, type ModelInfo } from "../models.js";
import { listSessions, type SessionSummary } from "../sessions.js";
import { singleLine, formatTokens } from "../util.js";
import { MAX_VISIBLE_LIST, spinnerFrames, symbols } from "./theme.js";

export type SettingsMode = "menu" | "models" | "sessions" | "providers";

export interface SettingsProps {
  active: ActiveConfig;
  config: Config;
  sessionId: string;
  initialMode?: SettingsMode;
  onChangeModel: (model: string) => void;
  onConnectProvider: (providerId: string) => void;
  onLoadSession: (id: string) => void;
  onNewSession: () => void;
  onDeleteSessions: (ids: string[]) => void;
  onTogglePinSessions: (ids: string[]) => void;
  onClose: () => void;
}

function Spinner() {
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setFrame((value) => (value + 1) % spinnerFrames.length), 80);
    return () => clearInterval(timer);
  }, []);
  return <Text dimColor>{spinnerFrames[frame]}</Text>;
}

function windowStart(count: number, index: number): number {
  if (count <= MAX_VISIBLE_LIST) return 0;
  const half = Math.floor(MAX_VISIBLE_LIST / 2);
  return Math.min(Math.max(0, index - half), count - MAX_VISIBLE_LIST);
}

function ago(iso: string): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return "";
  const diff = Date.now() - time;
  if (diff < 60_000) return "just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  return `${Math.floor(diff / 86_400_000)}d ago`;
}

const MENU_ITEMS = ["Model", "Providers", "Sessions", "New session", "Close"] as const;
type MenuItem = (typeof MENU_ITEMS)[number];

function providerState(config: Config, providerId: string): "active" | "connected" | "off" {
  if (config.provider === providerId) return "active";
  const stored = config.providers[providerId];
  const preset = PROVIDERS.find((provider) => provider.id === providerId);
  if (!stored) return "off";
  if (stored.apiKey || stored.model || stored.baseURL || preset?.keyOptional) return "connected";
  return "off";
}

export function Settings({
  active,
  config,
  sessionId,
  initialMode = "menu",
  onChangeModel,
  onConnectProvider,
  onLoadSession,
  onNewSession,
  onDeleteSessions,
  onTogglePinSessions,
  onClose,
}: SettingsProps) {
  const { columns, rows } = useWindowSize();
  const [mode, setMode] = useState<SettingsMode>(initialMode);
  const [menuIndex, setMenuIndex] = useState(0);
  const [notice, setNotice] = useState("");

  const [models, setModels] = useState<ModelInfo[] | null>(null);
  const [modelStatus, setModelStatus] = useState<"loading" | "ready" | "error">("loading");
  const [modelError, setModelError] = useState("");
  const [modelFilter, setModelFilter] = useState("");
  const [modelIndex, setModelIndex] = useState(0);
  const [retry, setRetry] = useState(0);

  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [sessionIndex, setSessionIndex] = useState(0);
  const [sessionFilter, setSessionFilter] = useState("");
  const [sessionFiltering, setSessionFiltering] = useState(false);
  const [sessionSelected, setSessionSelected] = useState<Set<string>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<string[] | null>(null);

  const [providerIndex, setProviderIndex] = useState(0);

  const fetchSeq = useRef(0);

  const modelOptions = useMemo(() => {
    const ids = (models ?? []).map((model) => model.id);
    if (active.model && !ids.includes(active.model)) ids.unshift(active.model);
    return ids;
  }, [models, active.model]);

  const visibleModels = useMemo(() => {
    const needle = modelFilter.trim().toLowerCase();
    if (!needle) return modelOptions;
    return modelOptions.filter((id) => id.toLowerCase().includes(needle));
  }, [modelOptions, modelFilter]);

  const visibleSessions = useMemo(() => {
    const needle = sessionFilter.trim().toLowerCase();
    if (!needle) return sessions;
    return sessions.filter(
      (session) =>
        session.title.toLowerCase().includes(needle) ||
        session.model.toLowerCase().includes(needle) ||
        session.cwd.toLowerCase().includes(needle),
    );
  }, [sessions, sessionFilter]);

  useEffect(() => {
    if (mode !== "models") return;
    const seq = ++fetchSeq.current;
    const controller = new AbortController();
    setModelStatus("loading");
    setModelError("");

    const load = async (): Promise<void> => {
      try {
        const list = await fetchModels({
          api: active.api,
          baseURL: active.baseURL,
          apiKey: active.apiKey,
          providerId: active.providerId,
          signal: controller.signal,
        });
        if (seq !== fetchSeq.current) return;
        setModels(list);
        setModelStatus("ready");
        const ids = list.map((model) => model.id);
        const index = ids.indexOf(active.model);
        setModelIndex(index >= 0 ? index : 0);
      } catch (error) {
        if (seq !== fetchSeq.current || controller.signal.aborted) return;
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

  function refreshSessions(): void {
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

  function chooseMenuItem(item: MenuItem): void {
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

  function selectModel(): void {
    const model = visibleModels[modelIndex];
    if (!model) return;
    onChangeModel(model);
    setNotice(`Model set to ${model}.`);
    setMode("menu");
  }

  function selectSession(): void {
    const session = visibleSessions[sessionIndex];
    if (!session) return;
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
        chooseMenuItem(MENU_ITEMS[menuIndex]!);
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
        if (modelFilter) setModelFilter((value) => value.slice(0, -1));
        return;
      }
      if (key.ctrl || key.meta || key.tab || key.delete) return;
      const clean = input.replace(/[\u0000-\u001f\u007f]/g, "").trim();
      if (clean) setModelFilter((value) => value + clean);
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
        if (provider) onConnectProvider(provider.id);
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
      if (key.ctrl || key.meta || key.tab || key.delete) return;
      const clean = input.replace(/[\u0000-\u001f\u007f]/g, "").trim();
      if (clean) setSessionFilter((value) => value + clean);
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
          if (next.has(session.id)) next.delete(session.id);
          else next.add(session.id);
          return next;
        });
      }
      return;
    }
    if (input.toLowerCase() === "a") {
      const visibleIds = visibleSessions.map((session) => session.id);
      const allSelected =
        visibleIds.length > 0 && visibleIds.every((id) => sessionSelected.has(id));
      setSessionSelected((current) => {
        const next = new Set(current);
        if (allSelected) {
          for (const id of visibleIds) next.delete(id);
        } else {
          for (const id of visibleIds) next.add(id);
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
      const ids =
        sessionSelected.size > 0
          ? [...sessionSelected]
          : current
            ? [current.id]
            : [];
      if (ids.length > 0) setPendingDelete(ids);
      return;
    }
    if (input.toLowerCase() === "p") {
      const current = visibleSessions[sessionIndex];
      const ids =
        sessionSelected.size > 0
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
  const connectedProviders = PROVIDERS.filter(
    (provider) => providerState(config, provider.id) !== "off",
  ).length;
  const currentSession = sessions.find((session) => session.id === sessionId);

  return (
    <Box flexDirection="column" minHeight={rows} paddingX={2} paddingY={1}>
      <Box flexDirection="column">
        <Box justifyContent="space-between">
          <Text bold>weocode · settings</Text>
          <Text dimColor>{active.providerName}</Text>
        </Box>
        <Text dimColor>{rule}</Text>
      </Box>

      {mode === "menu" ? (
        <Box flexDirection="column" marginTop={1}>
          {MENU_ITEMS.map((item, index) => {
            const selected = index === menuIndex;
            const value =
              item === "Model"
                ? singleLine(active.model, 34)
                : item === "Providers"
                  ? `${connectedProviders} connected`
                  : item === "Sessions"
                    ? `${sessions.length} saved`
                    : "";
            return (
              <Text key={item} dimColor={!selected}>
                <Text bold={selected}>
                  {selected ? `${symbols.pointer} ` : "  "}
                  {item.padEnd(16)}
                </Text>
                {value ? <Text dimColor>{value}</Text> : null}
              </Text>
            );
          })}
          {notice ? (
            <Box marginTop={1}>
              <Text bold>
                {symbols.ok} {notice}
              </Text>
            </Box>
          ) : null}
          <Box marginTop={1}>
            <Text dimColor>
              {symbols.up}
              {symbols.down} move · enter select · esc close
            </Text>
          </Box>
        </Box>
      ) : null}

      {mode === "models" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Choose a model</Text>
          <Text dimColor>
            {active.providerName} · {active.baseURL}
          </Text>
          <Box flexDirection="column" marginTop={1}>
            {modelStatus === "loading" ? (
              <Text dimColor>
                <Spinner /> fetching models…
              </Text>
            ) : null}
            {modelStatus === "ready" ? (
              <Text dimColor>
                {modelOptions.length} {modelOptions.length === 1 ? "model" : "models"} available
              </Text>
            ) : null}
            {modelStatus === "error" ? (
              <Box flexDirection="column">
                <Text dimColor wrap="wrap">
                  {symbols.warning} Could not load models
                </Text>
                <Text dimColor wrap="wrap">
                  {modelError}
                </Text>
                <Text dimColor>Showing the current model. ctrl+r retry.</Text>
              </Box>
            ) : null}
            {modelFilter ? (
              <Text dimColor>
                filter: <Text bold>{modelFilter}</Text>
              </Text>
            ) : null}
          </Box>
          <Box flexDirection="column" marginTop={1}>
            {visibleModels.slice(modelStart, modelStart + MAX_VISIBLE_LIST).map((id, index) => {
              const absolute = modelStart + index;
              const selected = absolute === modelIndex;
              const isCurrent = id === active.model;
              return (
                <Text key={id} dimColor={!selected}>
                  <Text bold={selected}>
                    {selected ? `${symbols.pointer} ` : "  "}
                    {id}
                  </Text>
                  {isCurrent ? <Text dimColor> current</Text> : null}
                </Text>
              );
            })}
            {visibleModels.length === 0 ? (
              <Text dimColor>No matches. esc back.</Text>
            ) : null}
          </Box>
          <Text dimColor>
            {symbols.up}
            {symbols.down} move · type to filter · enter select · esc back
          </Text>
        </Box>
      ) : null}

      {mode === "providers" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Providers</Text>
          <Text dimColor>
            {connectedProviders} connected · enter to connect or reconfigure
          </Text>
          <Box flexDirection="column" marginTop={1}>
            {PROVIDERS.slice(providerStart, providerStart + MAX_VISIBLE_LIST).map(
              (provider, index) => {
                const absolute = providerStart + index;
                const selected = absolute === providerIndex;
                const state = providerState(config, provider.id);
                return (
                  <Box key={provider.id} flexDirection="column">
                    <Text dimColor={!selected} wrap="truncate-end">
                      <Text bold={selected}>
                        {selected ? `${symbols.pointer} ` : "  "}
                        {provider.name.padEnd(18)}
                      </Text>
                      {state === "active" ? (
                        <Text bold> {symbols.ok} active</Text>
                      ) : state === "connected" ? (
                        <Text dimColor> {symbols.ok} connected</Text>
                      ) : (
                        <Text dimColor> not connected</Text>
                      )}
                    </Text>
                    {columns >= 80 ? (
                      <Text dimColor>
                        {"    "}
                        {provider.description}
                      </Text>
                    ) : null}
                  </Box>
                );
              },
            )}
          </Box>
          <Box marginTop={1}>
            <Text dimColor>
              {symbols.up}
              {symbols.down} move · enter connect · esc back
            </Text>
          </Box>
        </Box>
      ) : null}

      {mode === "sessions" ? (
        <Box flexDirection="column" marginTop={1}>
          <Text bold>Sessions</Text>
          <Text dimColor>
            {sessionFilter
              ? `${visibleSessions.length} of ${sessions.length} · filter: ${sessionFilter}${sessionFiltering ? "▌" : ""}`
              : `${sessions.length} saved`}
            {currentSession ? ` · current: ${singleLine(currentSession.title, 28)}` : ""}
          </Text>
          {sessionFiltering ? (
            <Text dimColor>type to search · enter apply · esc clear</Text>
          ) : null}
          <Box flexDirection="column" marginTop={1}>
            {visibleSessions.length === 0 ? (
              <Text dimColor>
                {sessions.length === 0
                  ? "No saved sessions yet. Send a message to create one."
                  : "No sessions match the filter."}
              </Text>
            ) : null}
            {visibleSessions
              .slice(sessionStart, sessionStart + MAX_VISIBLE_LIST)
              .map((session, index) => {
                const absolute = sessionStart + index;
                const selected = absolute === sessionIndex;
                const isCurrent = session.id === sessionId;
                const marked = sessionSelected.has(session.id);
                const tokens =
                  (session.usage?.inputTokens ?? 0) + (session.usage?.outputTokens ?? 0);
                return (
                  <Box key={session.id} flexDirection="column">
                    <Text dimColor={!selected}>
                      <Text dimColor>{marked ? "[x] " : "[ ] "}</Text>
                      <Text bold={selected}>
                        {selected ? `${symbols.pointer} ` : "  "}
                        {singleLine(session.title, Math.max(20, columns - 40))}
                      </Text>
                      {session.pinned ? <Text bold> ★</Text> : null}
                      {isCurrent ? <Text dimColor> current</Text> : null}
                    </Text>
                    <Text dimColor>
                      {"      "}
                      {ago(session.updatedAt)} · {session.messageCount} msg ·{" "}
                      {singleLine(session.model || "(model)", 20)}
                      {tokens > 0 ? ` · ${formatTokens(tokens)} tok` : ""}
                    </Text>
                  </Box>
                );
              })}
          </Box>
          {pendingDelete ? (
            <Box marginTop={1}>
              <Text bold>
                {symbols.warning} Delete {pendingDelete.length}{" "}
                {pendingDelete.length === 1 ? "session" : "sessions"}? press d again · esc
                cancel
              </Text>
            </Box>
          ) : null}
          {sessionSelected.size > 0 ? (
            <Box marginTop={1}>
              <Text dimColor>{sessionSelected.size} selected · d delete selected</Text>
            </Box>
          ) : null}
          <Box marginTop={1}>
            <Text dimColor>
              {symbols.up}
              {symbols.down} move · space select · a all · / search · enter open · n new · p
              pin · d delete · esc back
            </Text>
          </Box>
        </Box>
      ) : null}

      <Box flexGrow={1} />
      <Text dimColor>ctrl+w or esc close · ctrl+c close</Text>
    </Box>
  );
}
