import { generateText } from "ai";
import { z } from "zod";
import { encryptApiKey, maskApiKey } from "../crypto.ts";
import { AiProxyError, jsonResponse, normalizeUpstreamError } from "../errors.ts";
import {
  createLanguageModel,
  PROVIDER_PRESETS,
  resolveProviderConfig,
  type ProviderId,
} from "../providers.ts";
import { resolveUserAiCredentials } from "../auth.ts";
import type { AiProxyDeps, PublicAiConfig, UserAiConfigRow } from "../types.ts";

const providerSchema = z.enum([
  "deepseek",
  "openai",
  "openrouter",
  "gemini",
  "anthropic",
  "custom",
]);

const upsertKeySchema = z.object({
  provider: providerSchema,
  apiKey: z.string().trim().min(1, "API key is required"),
  defaultModel: z.string().trim().min(1, "Model is required").max(120),
  baseUrl: z.string().trim().nullable().optional(),
  label: z.string().trim().max(60).nullable().optional(),
  isActive: z.boolean().optional(),
});

const switchActiveSchema = z.object({
  provider: providerSchema,
  defaultModel: z.string().trim().min(1).max(120).optional(),
});

const testKeySchema = z.object({
  provider: providerSchema,
  apiKey: z.string().trim().min(1).optional(),
  baseUrl: z.string().trim().nullable().optional(),
  model: z.string().trim().min(1).max(120).optional(),
});

/** Maps a database `user_ai_configs` row into a secret-free client DTO. */
function toPublicConfig(row: UserAiConfigRow): PublicAiConfig {
  return {
    provider: row.provider,
    label: row.label,
    baseUrl: row.base_url,
    defaultModel: row.default_model,
    keyHint: row.key_hint,
    isActive: row.is_active,
    updatedAt: row.updated_at,
  };
}

/** Parses JSON body cleanly or throws `400 BAD_REQUEST`. */
async function parseJsonBody<T>(req: Request, schema: z.ZodType<T>): Promise<T> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new AiProxyError("BAD_REQUEST", "Invalid JSON request body", 400);
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new AiProxyError(
      "BAD_REQUEST",
      parsed.error.issues[0]?.message ?? "Invalid request payload",
      400,
    );
  }
  return parsed.data;
}

/**
 * Handles all `/ai-proxy/keys*` BYOK management endpoints for an authenticated user.
 *
 * @param req Incoming HTTP request.
 * @param subPath Normalized path starting at `/keys`.
 * @param userId Verified caller user ID.
 * @param deps Injected runtime dependencies.
 * @returns HTTP `Response` with CORS headers.
 */
export async function handleKeysRoute(
  req: Request,
  subPath: string,
  userId: string,
  deps: AiProxyDeps,
): Promise<Response> {
  const method = req.method.toUpperCase();

  // GET /keys
  if (method === "GET" && subPath === "/keys") {
    const rows = await deps.configStore.listByUser(userId);
    const configs = rows.map(toPublicConfig);
    const activeProvider = configs.find((c) => c.isActive)?.provider ?? null;
    return jsonResponse({ presets: PROVIDER_PRESETS, configs, activeProvider });
  }

  // POST /keys
  if (method === "POST" && subPath === "/keys") {
    const body = await parseJsonBody(req, upsertKeySchema);
    const resolved = resolveProviderConfig({
      provider: body.provider,
      model: body.defaultModel,
      baseUrl: body.baseUrl,
      allowLocalEndpoints: deps.allowLocalEndpoints,
    });

    const existing = await deps.configStore.listByUser(userId);
    const shouldActivate = body.isActive ?? existing.length === 0;
    const encryptedApiKey = await encryptApiKey(
      body.apiKey,
      { userId, provider: body.provider },
      deps.encryptionKey,
    );

    const saved = await deps.configStore.upsertConfig({
      userId,
      provider: body.provider,
      label: body.label?.trim() || null,
      baseUrl: body.provider === "custom" ? resolved.baseUrl : null,
      defaultModel: resolved.model,
      encryptedApiKey,
      keyHint: maskApiKey(body.apiKey),
      isActive: shouldActivate,
    });

    return jsonResponse({ config: toPublicConfig(saved) });
  }

  // PATCH /keys/active
  if (method === "PATCH" && subPath === "/keys/active") {
    const body = await parseJsonBody(req, switchActiveSchema);
    const updated = await deps.configStore.setActiveProvider(
      userId,
      body.provider,
      body.defaultModel,
    );
    if (!updated) {
      throw new AiProxyError(
        "NOT_FOUND",
        `No saved configuration found for '${body.provider}'`,
        404,
      );
    }
    return jsonResponse({ config: toPublicConfig(updated) });
  }

  // DELETE /keys/:provider
  if (method === "DELETE" && subPath.startsWith("/keys/")) {
    const providerParam = subPath.slice("/keys/".length);
    const parsed = providerSchema.safeParse(providerParam);
    if (!parsed.success) {
      throw new AiProxyError("BAD_REQUEST", "Invalid provider identifier", 400);
    }
    await deps.configStore.deleteByUserAndProvider(userId, parsed.data as ProviderId);
    return jsonResponse({ ok: true });
  }

  // POST /keys/test
  if (method === "POST" && subPath === "/keys/test") {
    const body = await parseJsonBody(req, testKeySchema);
    const startedAt = Date.now();

    try {
      const credentials = body.apiKey
        ? {
          ...resolveProviderConfig({
            provider: body.provider,
            model: body.model,
            baseUrl: body.baseUrl,
            allowLocalEndpoints: deps.allowLocalEndpoints,
          }),
          apiKey: body.apiKey,
        }
        : await resolveUserAiCredentials(deps, userId, {
          providerOverride: body.provider,
          modelOverride: body.model,
        });

      const model = createLanguageModel({
        ...credentials,
        fetch: deps.fetch,
      });

      await generateText({
        model,
        prompt: "Reply with ok.",
        maxOutputTokens: 1,
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(15_000),
      });

      return jsonResponse({
        ok: true,
        latencyMs: Math.max(0, Date.now() - startedAt),
      });
    } catch (error) {
      const normalized = normalizeUpstreamError(error);
      return jsonResponse({
        ok: false,
        code: normalized.code,
        message: normalized.message,
      });
    }
  }

  throw new AiProxyError("NOT_FOUND", "Endpoint not found", 404);
}
