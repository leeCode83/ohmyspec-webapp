/**
 * Client wrapper for `ai-proxy` `/keys*` BYOK management endpoints.
 * Never persists plaintext API keys in browser storage or caches.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAiProxyUrl, getSessionHeaders, toAiUserMessage } from "./errors";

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

/** Sanitized BYOK configuration metadata (contains only masked `keyHint`). */
export interface PublicAiConfig {
  provider: ProviderId;
  label: string | null;
  baseUrl: string | null;
  defaultModel: string;
  keyHint: string;
  isActive: boolean;
  updatedAt: string;
}

type ApiResult<T> =
  | ({ ok: true } & T)
  | { ok: false; code?: string; message: string };

async function requestByok<T>(
  client: SupabaseClient,
  subPath: string,
  init: RequestInit,
  fetchFn: typeof fetch = fetch,
): Promise<ApiResult<T>> {
  try {
    const authHeaders = await getSessionHeaders(client);
    const res = await fetchFn(getAiProxyUrl(subPath), {
      ...init,
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
        ...(init.headers as Record<string, string> | undefined),
      },
    });

    const data = (await res.json()) as Record<string, unknown>;
    if (!res.ok) {
      const code = typeof data.code === "string" ? data.code : undefined;
      const msg = typeof data.message === "string" ? data.message : undefined;
      return { ok: false, code, message: toAiUserMessage(code, msg) };
    }

    return { ok: true, ...(data as T) };
  } catch (error) {
    return {
      ok: false,
      message: toAiUserMessage(
        "UPSTREAM_ERROR",
        error instanceof Error ? error.message : undefined,
      ),
    };
  }
}

/** Fetches all provider presets, saved configs, and active provider. */
export function listByokKeys(
  client: SupabaseClient,
  fetchFn?: typeof fetch,
): Promise<
  ApiResult<{
    presets: ProviderPreset[];
    configs: PublicAiConfig[];
    activeProvider: ProviderId | null;
  }>
> {
  return requestByok(client, "/keys", { method: "GET" }, fetchFn);
}

/** Saves or replaces an encrypted API key for a provider. */
export function saveByokKey(
  client: SupabaseClient,
  payload: {
    provider: ProviderId;
    apiKey: string;
    defaultModel: string;
    baseUrl?: string | null;
    label?: string | null;
    isActive?: boolean;
  },
  fetchFn?: typeof fetch,
): Promise<ApiResult<{ config: PublicAiConfig }>> {
  return requestByok(
    client,
    "/keys",
    { method: "POST", body: JSON.stringify(payload) },
    fetchFn,
  );
}

/** Switches the user's active provider and optionally updates its model. */
export function setActiveByokProvider(
  client: SupabaseClient,
  payload: { provider: ProviderId; defaultModel?: string },
  fetchFn?: typeof fetch,
): Promise<ApiResult<{ config: PublicAiConfig }>> {
  return requestByok(
    client,
    "/keys/active",
    { method: "PATCH", body: JSON.stringify(payload) },
    fetchFn,
  );
}

/** Deletes a saved provider configuration. */
export function deleteByokKey(
  client: SupabaseClient,
  provider: ProviderId,
  fetchFn?: typeof fetch,
): Promise<ApiResult<{ ok: true }>> {
  return requestByok(client, `/keys/${provider}`, { method: "DELETE" }, fetchFn);
}

/** Tests an unsaved or saved provider connection (`POST /keys/test`). */
export async function testByokConnection(
  client: SupabaseClient,
  payload: {
    provider: ProviderId;
    apiKey?: string;
    baseUrl?: string | null;
    model?: string;
  },
  fetchFn: typeof fetch = fetch,
): Promise<
  | { ok: true; latencyMs: number }
  | { ok: false; code?: string; message: string }
> {
  const res = await requestByok<{
    ok: boolean;
    latencyMs?: number;
    code?: string;
    message?: string;
  }>(
    client,
    "/keys/test",
    { method: "POST", body: JSON.stringify(payload) },
    fetchFn,
  );

  if (!res.ok || res.code) {
    return {
      ok: false,
      code: res.code,
      message: toAiUserMessage(res.code, res.message),
    };
  }
  return { ok: true, latencyMs: res.latencyMs ?? 0 };
}
