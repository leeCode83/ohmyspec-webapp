import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { decryptApiKey } from "./crypto.ts";
import { AiProxyError } from "./errors.ts";
import { resolveProviderConfig, type ProviderId, type ResolvedProviderConfig } from "./providers.ts";
import type {
  AiConfigStore,
  AiProxyDeps,
  MatchedChunkRow,
  UserAiConfigRow,
  WorkspaceDb,
  WorkspaceDocumentRow,
} from "./types.ts";

/**
 * Wraps a user-scoped Supabase client so every workspace/document/RAG query
 * executes under the caller's JWT and Postgres RLS.
 *
 * @param client User-authenticated `SupabaseClient`.
 * @returns `WorkspaceDb` implementation.
 */
function createSupabaseWorkspaceDb(client: SupabaseClient): WorkspaceDb {
  return {
    async getLiveDocument(workspaceId, documentId) {
      const { data, error } = await client
        .from("documents")
        .select("id, workspace_id, title, type, source, file_type, version, content_md, deleted_at")
        .eq("id", documentId)
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .maybeSingle();
      if (error || !data) return null;
      return data as WorkspaceDocumentRow;
    },

    async findLiveDocumentByTitle(workspaceId, titleQuery) {
      const { data, error } = await client
        .from("documents")
        .select("id, workspace_id, title, type, source, file_type, version, content_md, deleted_at")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .ilike("title", `%${titleQuery}%`)
        .limit(1)
        .maybeSingle();
      if (error || !data) return null;
      return data as WorkspaceDocumentRow;
    },

    async searchLiveDocuments(workspaceId, query, limit) {
      const escaped = query.replace(/[%_]/g, "\\$&");
      const { data, error } = await client
        .from("documents")
        .select("id, title, type, content_md")
        .eq("workspace_id", workspaceId)
        .is("deleted_at", null)
        .or(`title.ilike.%${escaped}%,content_md.ilike.%${escaped}%`)
        .limit(limit);
      if (error || !data) return [];
      return data as Array<Pick<WorkspaceDocumentRow, "id" | "title" | "type" | "content_md">>;
    },

    async matchDocumentChunks(workspaceId, queryEmbedding, matchThreshold = 0.35, matchCount = 6) {
      const { data, error } = await client.rpc("match_document_chunks", {
        p_workspace_id: workspaceId,
        p_query_embedding: `[${queryEmbedding.join(",")}]`,
        p_match_threshold: matchThreshold,
        p_match_count: matchCount,
      });
      if (error || !data) return [];
      return data as MatchedChunkRow[];
    },
  };
}

/**
 * Wraps the `service_role` Supabase client strictly for `user_ai_configs`
 * persistence and retrieval.
 *
 * @param adminClient Service-role `SupabaseClient`.
 * @returns `AiConfigStore` implementation.
 */
function createSupabaseConfigStore(adminClient: SupabaseClient): AiConfigStore {
  const TABLE = "user_ai_configs";

  return {
    async listByUser(userId) {
      const { data, error } = await adminClient
        .from(TABLE)
        .select("*")
        .eq("user_id", userId)
        .order("updated_at", { ascending: false });
      if (error) throw new AiProxyError("INTERNAL_ERROR", "Failed to load AI configs", 500);
      return (data ?? []) as UserAiConfigRow[];
    },

    async getByUserAndProvider(userId, provider) {
      const { data, error } = await adminClient
        .from(TABLE)
        .select("*")
        .eq("user_id", userId)
        .eq("provider", provider)
        .maybeSingle();
      if (error) throw new AiProxyError("INTERNAL_ERROR", "Failed to load AI config", 500);
      return (data as UserAiConfigRow | null) ?? null;
    },

    async getActiveByUser(userId) {
      const { data, error } = await adminClient
        .from(TABLE)
        .select("*")
        .eq("user_id", userId)
        .eq("is_active", true)
        .maybeSingle();
      if (error) throw new AiProxyError("INTERNAL_ERROR", "Failed to load active AI config", 500);
      return (data as UserAiConfigRow | null) ?? null;
    },

    async upsertConfig(input) {
      if (input.isActive) {
        const { error: clearErr } = await adminClient
          .from(TABLE)
          .update({ is_active: false })
          .eq("user_id", input.userId)
          .eq("is_active", true);
        if (clearErr) throw new AiProxyError("INTERNAL_ERROR", "Failed to switch active key", 500);
      }

      const { data, error } = await adminClient
        .from(TABLE)
        .upsert(
          {
            user_id: input.userId,
            provider: input.provider,
            label: input.label,
            base_url: input.baseUrl,
            default_model: input.defaultModel,
            encrypted_api_key: input.encryptedApiKey,
            key_hint: input.keyHint,
            is_active: input.isActive,
          },
          { onConflict: "user_id,provider" },
        )
        .select("*")
        .single();

      if (error || !data) {
        throw new AiProxyError("INTERNAL_ERROR", "Failed to save AI config", 500);
      }
      return data as UserAiConfigRow;
    },

    async setActiveProvider(userId, provider, defaultModel) {
      const existing = await this.getByUserAndProvider(userId, provider);
      if (!existing) return null;

      await adminClient
        .from(TABLE)
        .update({ is_active: false })
        .eq("user_id", userId)
        .eq("is_active", true);

      const updates: Record<string, unknown> = { is_active: true };
      if (defaultModel) updates.default_model = defaultModel;

      const { data, error } = await adminClient
        .from(TABLE)
        .update(updates)
        .eq("user_id", userId)
        .eq("provider", provider)
        .select("*")
        .single();

      if (error || !data) {
        throw new AiProxyError("INTERNAL_ERROR", "Failed to activate AI provider", 500);
      }
      return data as UserAiConfigRow;
    },

    async deleteByUserAndProvider(userId, provider) {
      const existing = await this.getByUserAndProvider(userId, provider);
      if (!existing) return { deletedWasActive: false };

      const { error } = await adminClient
        .from(TABLE)
        .delete()
        .eq("user_id", userId)
        .eq("provider", provider);
      if (error) throw new AiProxyError("INTERNAL_ERROR", "Failed to delete AI config", 500);

      if (existing.is_active) {
        const remaining = await this.listByUser(userId);
        if (remaining.length > 0) {
          await adminClient
            .from(TABLE)
            .update({ is_active: true })
            .eq("id", remaining[0].id);
        }
      }

      return { deletedWasActive: existing.is_active };
    },
  };
}

/**
 * Resolves the caller's active (or overridden) BYOK provider config and lazily
 * decrypts the stored API key. Throws `422 NO_API_KEY` if no key is configured.
 *
 * @param deps Runtime dependencies.
 * @param userId Verified caller user ID.
 * @param override Optional per-request provider/model override.
 * @returns Resolved provider config plus decrypted `apiKey`.
 */
export async function resolveUserAiCredentials(
  deps: AiProxyDeps,
  userId: string,
  override?: { providerOverride?: ProviderId; modelOverride?: string },
): Promise<ResolvedProviderConfig & { apiKey: string }> {
  const row = override?.providerOverride
    ? await deps.configStore.getByUserAndProvider(userId, override.providerOverride)
    : await deps.configStore.getActiveByUser(userId);

  if (!row) {
    throw new AiProxyError(
      "NO_API_KEY",
      "No API key configured for this provider. Add one in Settings.",
      422,
    );
  }

  const apiKey = await decryptApiKey(
    row.encrypted_api_key,
    { userId, provider: row.provider },
    deps.encryptionKey,
  );

  const resolved = resolveProviderConfig({
    provider: row.provider,
    model: override?.modelOverride?.trim() || row.default_model,
    baseUrl: row.base_url,
    allowLocalEndpoints: deps.allowLocalEndpoints,
  });

  return { ...resolved, apiKey };
}

/**
 * Builds production `AiProxyDeps` from Supabase Edge Function environment
 * variables (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`,
 * `BYOK_ENCRYPTION_KEY`, `ALLOW_LOCAL_AI_ENDPOINTS`).
 *
 * @returns Production dependency bundle for `handleAiProxyRequest`.
 */
export function createSupabaseDeps(): AiProxyDeps {
  const supabaseUrl = Deno.env.get("SUPABASE_URL") ?? "";
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
  const encryptionKey = Deno.env.get("BYOK_ENCRYPTION_KEY") ?? "";
  const allowLocalEndpoints = Deno.env.get("ALLOW_LOCAL_AI_ENDPOINTS") === "true";

  const adminClient = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return {
    encryptionKey,
    allowLocalEndpoints,
    configStore: createSupabaseConfigStore(adminClient),
    async authenticateUser(authHeader) {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return null;
      }
      const userClient = createClient(supabaseUrl, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
        auth: { persistSession: false, autoRefreshToken: false },
      });
      const { data, error } = await userClient.auth.getUser();
      if (error || !data.user) {
        return null;
      }
      return {
        userId: data.user.id,
        db: createSupabaseWorkspaceDb(userClient),
      };
    },
  };
}
