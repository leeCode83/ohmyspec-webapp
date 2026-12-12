import { assertEquals, assertThrows } from "@std/assert";
import {
  createLanguageModel,
  PROVIDER_PRESETS,
  resolveProviderConfig,
} from "./providers.ts";

Deno.test("PROVIDER_PRESETS includes all 6 providers with DeepSeek default", () => {
  const ids = PROVIDER_PRESETS.map((p) => p.id);
  assertEquals(ids, ["deepseek", "openai", "openrouter", "gemini", "anthropic", "custom"]);

  const deepseek = PROVIDER_PRESETS.find((p) => p.id === "deepseek");
  assertEquals(deepseek?.defaultModel, "deepseek-flash");
  assertEquals(deepseek?.recommendedModels.includes("deepseek-v4-pro"), true);
  assertEquals(deepseek?.isDefault, true);
});

Deno.test("resolveProviderConfig resolves preset URL, custom URL, and OpenRouter headers", () => {
  const ds = resolveProviderConfig({ provider: "deepseek" });
  assertEquals(ds.baseUrl, "https://api.deepseek.com");
  assertEquals(ds.model, "deepseek-flash");
  assertEquals(ds.headers, undefined);

  const or = resolveProviderConfig({ provider: "openrouter", model: "openai/gpt-4o-mini" });
  assertEquals(or.baseUrl, "https://openrouter.ai/api/v1");
  assertEquals(or.model, "openai/gpt-4o-mini");
  assertEquals(or.headers?.["X-OpenRouter-Title"], "OhmySpec");

  const custom = resolveProviderConfig({
    provider: "custom",
    baseUrl: "https://llm.example.com/v1/",
    model: "llama-3.3-70b",
  });
  assertEquals(custom.baseUrl, "https://llm.example.com/v1");
  assertEquals(custom.model, "llama-3.3-70b");
});

Deno.test("resolveProviderConfig rejects missing custom baseUrl or non-custom baseUrl override", () => {
  assertThrows(() => resolveProviderConfig({ provider: "custom", model: "local" }));
  assertThrows(() =>
    resolveProviderConfig({ provider: "openai", baseUrl: "https://evil.example.com" })
  );
  assertThrows(() =>
    resolveProviderConfig({ provider: "custom", baseUrl: "http://127.0.0.1:11434/v1" })
  );
});

Deno.test("createLanguageModel builds an OpenAI-compatible chat model", () => {
  const resolved = resolveProviderConfig({ provider: "deepseek" });
  const model = createLanguageModel({
    ...resolved,
    apiKey: "sk-test-key",
  });

  assertEquals(model.modelId, "deepseek-flash");
});
