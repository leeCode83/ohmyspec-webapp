import type { SupabaseClient } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteByokKey,
  listByokKeys,
  saveByokKey,
  setActiveByokProvider,
  testByokConnection,
} from "./byok-client";

function createMockSupabase(token: string | null = "jwt-token-123"): SupabaseClient {
  return {
    auth: {
      getSession: vi.fn(async () => ({
        data: { session: token ? { access_token: token } : null },
      })),
    },
  } as unknown as SupabaseClient;
}

describe("byok-client", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key-123";
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("injects Bearer JWT and apikey headers on GET /keys", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ presets: [], configs: [], activeProvider: null }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );

    const res = await listByokKeys(createMockSupabase(), fetchMock as typeof fetch);
    expect(res.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://127.0.0.1:54321/functions/v1/ai-proxy/keys");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer jwt-token-123");
    expect((init.headers as Record<string, string>).apikey).toBe("anon-key-123");
  });

  it("saves key via POST /keys and returns sanitized config", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          config: {
            provider: "deepseek",
            label: null,
            baseUrl: null,
            defaultModel: "deepseek-flash",
            keyHint: "••••a1b2",
            isActive: true,
            updatedAt: "2026-12-12T00:00:00Z",
          },
        }),
        { status: 200 },
      ),
    );

    const res = await saveByokKey(
      createMockSupabase(),
      {
        provider: "deepseek",
        apiKey: "sk-test-a1b2",
        defaultModel: "deepseek-flash",
      },
      fetchMock as typeof fetch,
    );

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.config.keyHint).toBe("••••a1b2");
    }
  });

  it("maps testConnection 200 ok:false INVALID_API_KEY to Indonesian message", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({ ok: false, code: "INVALID_API_KEY", message: "Bad key" }),
        { status: 200 },
      ),
    );

    const res = await testByokConnection(
      createMockSupabase(),
      { provider: "deepseek", apiKey: "sk-bad", model: "deepseek-flash" },
      fetchMock as typeof fetch,
    );

    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.message).toContain("API key ditolak");
    }
  });

  it("supports setActiveByokProvider and deleteByokKey", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({ ok: true, config: { provider: "openai", isActive: true } }), {
        status: 200,
      }),
    );

    const switched = await setActiveByokProvider(
      createMockSupabase(),
      { provider: "openai" },
      fetchMock as typeof fetch,
    );
    expect(switched.ok).toBe(true);

    const deleted = await deleteByokKey(
      createMockSupabase(),
      "openai",
      fetchMock as typeof fetch,
    );
    expect(deleted.ok).toBe(true);
  });
});
