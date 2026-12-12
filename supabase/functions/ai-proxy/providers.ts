import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { AiProxyError } from "./errors.ts";
import { validateCustomBaseUrl } from "./ssrf.ts";

/** Supported OpenAI-compatible AI provider identifiers. */
export type ProviderId =
  | "deepseek"
  | "openai"
  | "openrouter"
  | "gemini"
  | "anthropic"
  | "custom";

/** Static preset metadata returned by `GET /ai-proxy/keys`. */
export interface ProviderPreset {
  id: ProviderId;
  name: string;
  baseUrl: string | null;
  defaultModel: string;
  recommendedModels: string[];
  isDefault: boolean;
}

/** Resolved provider connection parameters ready for model construction. */
export interface ResolvedProviderConfig {
  provider: ProviderId;
  baseUrl: string;
  model: string;
  headers?: Record<string, string>;
}

/** Ordered catalog of built-in OpenAI-compatible presets plus Custom. */
export const PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com",
    defaultModel: "deepseek-flash",
    recommendedModels: ["deepseek-flash", "deepseek-v4-pro"],
    isDefault: true,
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    recommendedModels: ["gpt-4o-mini", "gpt-4o", "o3-mini"],
    isDefault: false,
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "deepseek/deepseek-chat",
    recommendedModels: [
      "deepseek/deepseek-chat",
      "openai/gpt-4o-mini",
      "anthropic/claude-sonnet-4-5",
    ],
    isDefault: false,
  },
  {
    id: "gemini",
    name: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-flash",
    recommendedModels: ["gemini-2.5-flash", "gemini-2.5-pro"],
    isDefault: false,
  },
  {
    id: "anthropic",
    name: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-5",
    recommendedModels: ["claude-sonnet-4-5", "claude-haiku-4-5"],
    isDefault: false,
  },
  {
    id: "custom",
    name: "Custom",
    baseUrl: null,
    defaultModel: "",
    recommendedModels: [],
    isDefault: false,
  },
];

const PRESET_MAP = new Map<ProviderId, ProviderPreset>(
  PROVIDER_PRESETS.map((preset) => [preset.id, preset]),
);

/**
 * Resolves and validates endpoint URL, model identifier, and optional provider
 * headers for any of the six supported provider targets.
 *
 * @param input Provider ID, optional model override, optional custom base URL, and SSRF dev flag.
 * @returns Validated provider connection descriptor.
 * @throws {AiProxyError} If provider is invalid or custom/non-custom `baseUrl` rules are violated.
 */
export function resolveProviderConfig(input: {
  provider: ProviderId;
  model?: string | null;
  baseUrl?: string | null;
  allowLocalEndpoints?: boolean;
}): ResolvedProviderConfig {
  const preset = PRESET_MAP.get(input.provider);
  if (!preset) {
    throw new AiProxyError("BAD_REQUEST", `Unsupported provider: ${input.provider}`, 400);
  }

  const trimmedBaseUrl = input.baseUrl?.trim() || null;
  let resolvedUrl: string;

  if (input.provider === "custom") {
    if (!trimmedBaseUrl) {
      throw new AiProxyError("BAD_REQUEST", "Custom provider requires baseUrl", 400);
    }
    resolvedUrl = validateCustomBaseUrl(trimmedBaseUrl, {
      allowLocalEndpoints: input.allowLocalEndpoints,
    });
  } else {
    if (trimmedBaseUrl) {
      throw new AiProxyError(
        "BAD_REQUEST",
        `Built-in provider '${input.provider}' does not accept a custom baseUrl`,
        400,
      );
    }
    resolvedUrl = preset.baseUrl!;
  }

  const model = (input.model?.trim() || preset.defaultModel).trim();
  if (!model) {
    throw new AiProxyError("BAD_REQUEST", "Model identifier is required", 400);
  }

  const headers = input.provider === "openrouter"
    ? {
      "HTTP-Referer": "https://ohmyspec.app",
      "X-OpenRouter-Title": "OhmySpec",
    }
    : undefined;

  return {
    provider: input.provider,
    baseUrl: resolvedUrl,
    model,
    headers,
  };
}

/**
 * Constructs a Vercel AI SDK OpenAI-compatible chat model instance for the
 * resolved provider configuration.
 *
 * @param config Resolved provider config plus decrypted API key and optional custom `fetch`.
 * @returns Chat language model instance ready for `streamText` or `generateText`.
 */
export function createLanguageModel(
  config: ResolvedProviderConfig & {
    apiKey: string;
    fetch?: typeof fetch;
  },
) {
  const provider = createOpenAICompatible({
    name: config.provider,
    baseURL: config.baseUrl,
    apiKey: config.apiKey,
    headers: config.headers,
    fetch: config.fetch,
  });

  return provider.chatModel(config.model);
}
