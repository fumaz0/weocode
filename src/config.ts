import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CONFIG_DIR_NAME } from "./version.js";

export type ApiStyle = "openai" | "anthropic";

export interface ProviderPreset {
  id: string;
  name: string;
  description: string;
  api: ApiStyle;
  baseURL: string;
  models: string[];
  keyOptional?: boolean;
  keyUrl?: string;
  custom?: boolean;
}

export const PROVIDERS: ProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    description: "DeepSeek V3 / R1 — strong coding models, low cost",
    api: "openai",
    baseURL: "https://api.deepseek.com/v1",
    models: ["deepseek-chat", "deepseek-reasoner"],
    keyUrl: "https://platform.deepseek.com/api_keys",
  },
  {
    id: "openai",
    name: "OpenAI",
    description: "GPT and o-series models",
    api: "openai",
    baseURL: "https://api.openai.com/v1",
    models: ["gpt-5.1", "gpt-5", "gpt-4.1", "gpt-4o", "o4-mini"],
    keyUrl: "https://platform.openai.com/api-keys",
  },
  {
    id: "anthropic",
    name: "Anthropic",
    description: "Claude models via the Messages API",
    api: "anthropic",
    baseURL: "https://api.anthropic.com",
    models: ["claude-sonnet-4-5", "claude-opus-4-1", "claude-haiku-4-5", "claude-3-7-sonnet-latest"],
    keyUrl: "https://console.anthropic.com/settings/keys",
  },
  {
    id: "google",
    name: "Google Gemini",
    description: "Gemini models via the OpenAI-compatible endpoint",
    api: "openai",
    baseURL: "https://generativelanguage.googleapis.com/v1beta/openai",
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    keyUrl: "https://aistudio.google.com/apikey",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    description: "One key for many providers and models",
    api: "openai",
    baseURL: "https://openrouter.ai/api/v1",
    models: [
      "anthropic/claude-sonnet-4.5",
      "openai/gpt-5",
      "deepseek/deepseek-chat",
      "google/gemini-2.5-pro",
      "qwen/qwen3-coder",
    ],
    keyUrl: "https://openrouter.ai/keys",
  },
  {
    id: "groq",
    name: "Groq",
    description: "Fast inference for open models",
    api: "openai",
    baseURL: "https://api.groq.com/openai/v1",
    models: ["llama-3.3-70b-versatile", "moonshotai/kimi-k2-instruct", "qwen/qwen3-32b"],
    keyUrl: "https://console.groq.com/keys",
  },
  {
    id: "mistral",
    name: "Mistral",
    description: "Mistral and Codestral models",
    api: "openai",
    baseURL: "https://api.mistral.ai/v1",
    models: ["mistral-large-latest", "codestral-latest", "mistral-small-latest"],
    keyUrl: "https://console.mistral.ai/api-keys",
  },
  {
    id: "xai",
    name: "xAI",
    description: "Grok models",
    api: "openai",
    baseURL: "https://api.x.ai/v1",
    models: ["grok-4", "grok-3", "grok-3-mini"],
    keyUrl: "https://console.x.ai",
  },
  {
    id: "ollama",
    name: "Ollama (local)",
    description: "Run models locally — no API key required",
    api: "openai",
    baseURL: "http://localhost:11434/v1",
    models: ["qwen3-coder", "qwen2.5-coder", "llama3.1", "deepseek-coder-v2"],
    keyOptional: true,
  },
  {
    id: "custom",
    name: "Custom endpoint",
    description: "Any OpenAI-compatible API (LM Studio, vLLM, proxy…)",
    api: "openai",
    baseURL: "",
    models: [],
    keyOptional: true,
    custom: true,
  },
];

export interface ProviderSettings {
  apiKey?: string;
  baseURL?: string;
  model?: string;
}

export interface Config {
  version: 1;
  provider: string;
  providers: Record<string, ProviderSettings>;
  createdAt: string;
  updatedAt: string;
}

export interface ActiveConfig {
  providerId: string;
  providerName: string;
  api: ApiStyle;
  baseURL: string;
  model: string;
  apiKey: string;
  configPath: string;
  provider: ProviderPreset;
}

export function getConfigDir(): string {
  return process.env.WEOCODE_HOME || path.join(os.homedir(), CONFIG_DIR_NAME);
}

export function getConfigPath(): string {
  return path.join(getConfigDir(), "config.json");
}

export function providerById(id: string): ProviderPreset {
  return PROVIDERS.find((provider) => provider.id === id) ?? PROVIDERS[PROVIDERS.length - 1]!;
}

export function loadConfig(): Config | null {
  const file = getConfigPath();
  try {
    const raw = fs.readFileSync(file, "utf8");
    const data = JSON.parse(raw) as Config;
    if (!data || typeof data !== "object" || !data.providers) return null;
    if (!data.provider) return null;
    // Migrate configs that still point at a provider we no longer ship.
    if (!PROVIDERS.some((provider) => provider.id === data.provider)) {
      const fallback = PROVIDERS.find((provider) => {
        const settings = data.providers[provider.id];
        return (
          settings &&
          (settings.apiKey || provider.keyOptional) &&
          (settings.model || provider.models.length > 0)
        );
      });
      data.provider = fallback?.id ?? "deepseek";
    }
    return data;
  } catch {
    return null;
  }
}

export function saveConfig(config: Config): void {
  const dir = getConfigDir();
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const file = getConfigPath();
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
  fs.renameSync(tmp, file);
  try {
    fs.chmodSync(file, 0o600);
  } catch {
    // Windows has no POSIX permissions; ignore.
  }
}

export function createConfig(
  providerId: string,
  settings: ProviderSettings,
  base?: Config | null,
): Config {
  const now = new Date().toISOString();
  const existing = base ?? {
    version: 1 as const,
    provider: providerId,
    providers: {},
    createdAt: now,
    updatedAt: now,
  };
  return {
    ...existing,
    version: 1,
    provider: providerId,
    providers: {
      ...existing.providers,
      [providerId]: {
        ...existing.providers[providerId],
        ...settings,
      },
    },
    updatedAt: now,
  };
}

export function normalizeBaseURL(value: string): string {
  return value.trim().replace(/\/+$/, "");
}

export function getActiveConfig(config: Config): ActiveConfig {
  const provider = providerById(config.provider);
  const settings = config.providers[provider.id] ?? {};
  const envProvider = process.env.WEOCODE_PROVIDER;
  const actualProvider = envProvider ? providerById(envProvider) : provider;
  const actualSettings = envProvider ? config.providers[actualProvider.id] ?? {} : settings;
  const baseURL = normalizeBaseURL(
    process.env.WEOCODE_BASE_URL || actualSettings.baseURL || actualProvider.baseURL,
  );
  const model = process.env.WEOCODE_MODEL || actualSettings.model || actualProvider.models[0] || "";
  const apiKey = process.env.WEOCODE_API_KEY || actualSettings.apiKey || "";
  return {
    providerId: actualProvider.id,
    providerName: actualProvider.name,
    api: actualProvider.api,
    baseURL,
    model,
    apiKey,
    configPath: getConfigPath(),
    provider: actualProvider,
  };
}

export function isConfigUsable(config: Config | null): config is Config {
  if (!config) return false;
  const active = getActiveConfig(config);
  return Boolean(active.model && active.baseURL && (active.apiKey || active.provider.keyOptional));
}

export function configFromEnvironment(): Config | null {
  if (!process.env.WEOCODE_BASE_URL || !process.env.WEOCODE_MODEL) return null;
  const now = new Date().toISOString();
  const providerId = process.env.WEOCODE_PROVIDER || "custom";
  return {
    version: 1,
    provider: providerId,
    providers: {
      [providerId]: {
        apiKey: process.env.WEOCODE_API_KEY,
        baseURL: process.env.WEOCODE_BASE_URL,
        model: process.env.WEOCODE_MODEL,
      },
    },
    createdAt: now,
    updatedAt: now,
  };
}
