import { assertEquals, assertExists } from "@std/assert";
import { handleAiProxyRequest } from "../router.ts";
import {
  createInMemoryConfigStore,
  createMockDeps,
  mockOpenAiCompletionFetch,
  TEST_USER_ID,
} from "../test_helpers.ts";

function authedRequest(path: string, init?: RequestInit): Request {
  return new Request(`http://localhost/ai-proxy${path}`, {
    ...init,
    headers: {
      Authorization: "Bearer valid-jwt",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
}

Deno.test("OPTIONS preflight returns 204 with CORS headers without auth", async () => {
  const deps = createMockDeps({ userId: null });
  const res = await handleAiProxyRequest(
    new Request("http://localhost/ai-proxy/keys", { method: "OPTIONS" }),
    deps,
  );

  assertEquals(res.status, 204);
  assertEquals(res.headers.get("Access-Control-Allow-Origin"), "*");
});

Deno.test("Missing or invalid JWT returns 401 UNAUTHORIZED", async () => {
  const deps = createMockDeps({ userId: null });
  const res = await handleAiProxyRequest(
    new Request("http://localhost/ai-proxy/keys", { method: "GET" }),
    deps,
  );

  assertEquals(res.status, 401);
  assertEquals((await res.json()).code, "UNAUTHORIZED");
});

Deno.test("POST /keys encrypts secret, activates first key, and returns masked hint only", async () => {
  const store = createInMemoryConfigStore();
  const deps = createMockDeps({ configStore: store });

  const saveRes = await handleAiProxyRequest(
    authedRequest("/keys", {
      method: "POST",
      body: JSON.stringify({
        provider: "deepseek",
        apiKey: "sk-deepseek-secret-9876",
        defaultModel: "deepseek-flash",
      }),
    }),
    deps,
  );

  assertEquals(saveRes.status, 200);
  const saveJson = await saveRes.json();
  assertEquals(saveJson.config.keyHint, "••••9876");
  assertEquals(saveJson.config.isActive, true);
  assertEquals(saveJson.config.encrypted_api_key, undefined);
  assertEquals(saveJson.config.apiKey, undefined);

  // Stored row in configStore must be AES-GCM ciphertext, never plaintext
  const stored = await store.getByUserAndProvider(TEST_USER_ID, "deepseek");
  assertExists(stored);
  assertEquals(stored.encrypted_api_key.startsWith("v1:"), true);
  assertEquals(stored.encrypted_api_key.includes("9876"), false);

  // GET /keys lists presets + sanitized configs
  const listRes = await handleAiProxyRequest(authedRequest("/keys", { method: "GET" }), deps);
  assertEquals(listRes.status, 200);
  const listJson = await listRes.json();
  assertEquals(listJson.presets.length, 6);
  assertEquals(listJson.activeProvider, "deepseek");
  assertEquals(listJson.configs[0].keyHint, "••••9876");
});

Deno.test("POST /keys rejects SSRF custom URLs with 400 SSRF_BLOCKED", async () => {
  const deps = createMockDeps();
  const res = await handleAiProxyRequest(
    authedRequest("/keys", {
      method: "POST",
      body: JSON.stringify({
        provider: "custom",
        apiKey: "sk-local",
        baseUrl: "http://169.254.169.254/latest/meta-data",
        defaultModel: "llama-3",
      }),
    }),
    deps,
  );

  assertEquals(res.status, 400);
  assertEquals((await res.json()).code, "SSRF_BLOCKED");
});

Deno.test("PATCH /keys/active switches provider and DELETE /keys/:provider promotes fallback", async () => {
  const deps = createMockDeps();

  await handleAiProxyRequest(
    authedRequest("/keys", {
      method: "POST",
      body: JSON.stringify({ provider: "deepseek", apiKey: "sk-ds-1111", defaultModel: "deepseek-flash" }),
    }),
    deps,
  );
  await handleAiProxyRequest(
    authedRequest("/keys", {
      method: "POST",
      body: JSON.stringify({ provider: "openai", apiKey: "sk-oa-2222", defaultModel: "gpt-4o-mini" }),
    }),
    deps,
  );

  const patchRes = await handleAiProxyRequest(
    authedRequest("/keys/active", {
      method: "PATCH",
      body: JSON.stringify({ provider: "openai", defaultModel: "gpt-4o" }),
    }),
    deps,
  );
  assertEquals(patchRes.status, 200);
  const patchJson = await patchRes.json();
  assertEquals(patchJson.config.provider, "openai");
  assertEquals(patchJson.config.defaultModel, "gpt-4o");
  assertEquals(patchJson.config.isActive, true);

  // Deleting active openai promotes deepseek
  const delRes = await handleAiProxyRequest(
    authedRequest("/keys/openai", { method: "DELETE" }),
    deps,
  );
  assertEquals(delRes.status, 200);

  const listRes = await handleAiProxyRequest(authedRequest("/keys", { method: "GET" }), deps);
  const listJson = await listRes.json();
  assertEquals(listJson.activeProvider, "deepseek");
  assertEquals(listJson.configs.length, 1);
});

Deno.test("POST /keys/test maps 200 success and 401/404/429 upstream errors", async () => {
  const okDeps = createMockDeps({
    fetch: mockOpenAiCompletionFetch(200, {
      id: "chatcmpl-1",
      object: "chat.completion",
      choices: [{ index: 0, message: { role: "assistant", content: "ok" }, finish_reason: "stop" }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    }),
  });

  const okRes = await handleAiProxyRequest(
    authedRequest("/keys/test", {
      method: "POST",
      body: JSON.stringify({
        provider: "deepseek",
        apiKey: "sk-valid-key",
        model: "deepseek-flash",
      }),
    }),
    okDeps,
  );
  assertEquals(okRes.status, 200);
  const okJson = await okRes.json();
  assertEquals(okJson.ok, true);
  assertEquals(typeof okJson.latencyMs, "number");

  for (
    const [status, expectedCode] of [
      [401, "INVALID_API_KEY"],
      [404, "MODEL_NOT_FOUND"],
      [429, "RATE_LIMITED"],
    ] as const
  ) {
    const errDeps = createMockDeps({
      fetch: mockOpenAiCompletionFetch(status, { error: { message: "err" } }),
    });
    const errRes = await handleAiProxyRequest(
      authedRequest("/keys/test", {
        method: "POST",
        body: JSON.stringify({
          provider: "deepseek",
          apiKey: "sk-bad-key",
          model: "deepseek-flash",
        }),
      }),
      errDeps,
    );
    assertEquals(errRes.status, 200);
    const errJson = await errRes.json();
    assertEquals(errJson.ok, false);
    assertEquals(errJson.code, expectedCode);
  }
});
