import type { ActiveConfig } from "../config.js";
import { ProviderError, type StreamHandlers, type StreamOptions, type StreamResult } from "./types.js";
import { streamOpenAI } from "./openai.js";
import { streamAnthropic } from "./anthropic.js";

export async function streamChat(
  active: ActiveConfig,
  options: StreamOptions,
  handlers: StreamHandlers,
): Promise<StreamResult> {
  if (!active.baseURL) {
    throw new ProviderError("No API endpoint configured.", {
      hint: "Run `weocode setup` and set a base URL for your provider.",
    });
  }
  if (!active.model) {
    throw new ProviderError("No model configured.", {
      hint: "Run `weocode setup` and choose a model.",
    });
  }
  if (!active.apiKey && !active.provider.keyOptional) {
    throw new ProviderError("No API key configured.", {
      hint: "Run `weocode setup` and add your API key.",
    });
  }

  if (active.api === "anthropic") {
    return streamAnthropic(
      { ...options, apiKey: active.apiKey, baseURL: active.baseURL },
      handlers,
    );
  }
  return streamOpenAI(
    { ...options, apiKey: active.apiKey, baseURL: active.baseURL },
    handlers,
  );
}

export { ProviderError };
export type { StreamResult, StreamHandlers };
