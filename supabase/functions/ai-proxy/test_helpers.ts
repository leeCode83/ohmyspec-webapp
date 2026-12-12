import type { ProviderId } from "./providers.ts";
import type {
  AiConfigStore,
  AiProxyDeps,
  MatchedChunkRow,
  UserAiConfigRow,
  WorkspaceDb,
  WorkspaceDocumentRow,
} from "./types.ts";

export const TEST_ENCRYPTION_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(5)));
export const TEST_USER_ID = "11111111-1111-1111-1111-111111111111";
export const TEST_WORKSPACE_ID = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";

/** Creates an in-memory `AiConfigStore` for unit/handler tests. */
export function createInMemoryConfigStore(
  initialRows: UserAiConfigRow[] = [],
): AiConfigStore {
  const rows: UserAiConfigRow[] = [...initialRows];

  return {
    listByUser(userId) {
      return Promise.resolve(
        rows
          .filter((r) => r.user_id === userId)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at)),
      );
    },
    getByUserAndProvider(userId, provider) {
      return Promise.resolve(
        rows.find((r) => r.user_id === userId && r.provider === provider) ?? null,
      );
    },
    getActiveByUser(userId) {
      return Promise.resolve(
        rows.find((r) => r.user_id === userId && r.is_active) ?? null,
      );
    },
    upsertConfig(input) {
      const now = new Date().toISOString();
      if (input.isActive) {
        for (const r of rows) {
          if (r.user_id === input.userId) r.is_active = false;
        }
      }
      const existing = rows.find(
        (r) => r.user_id === input.userId && r.provider === input.provider,
      );
      if (existing) {
        existing.label = input.label;
        existing.base_url = input.baseUrl;
        existing.default_model = input.defaultModel;
        existing.encrypted_api_key = input.encryptedApiKey;
        existing.key_hint = input.keyHint;
        existing.is_active = input.isActive;
        existing.updated_at = now;
        return Promise.resolve({ ...existing });
      }
      const created: UserAiConfigRow = {
        id: crypto.randomUUID(),
        user_id: input.userId,
        provider: input.provider,
        label: input.label,
        base_url: input.baseUrl,
        default_model: input.defaultModel,
        encrypted_api_key: input.encryptedApiKey,
        key_hint: input.keyHint,
        is_active: input.isActive,
        created_at: now,
        updated_at: now,
      };
      rows.push(created);
      return Promise.resolve({ ...created });
    },
    setActiveProvider(userId, provider, defaultModel) {
      const target = rows.find((r) => r.user_id === userId && r.provider === provider);
      if (!target) return Promise.resolve(null);
      for (const r of rows) {
        if (r.user_id === userId) r.is_active = false;
      }
      target.is_active = true;
      if (defaultModel) target.default_model = defaultModel;
      target.updated_at = new Date().toISOString();
      return Promise.resolve({ ...target });
    },
    deleteByUserAndProvider(userId, provider) {
      const idx = rows.findIndex((r) => r.user_id === userId && r.provider === provider);
      if (idx === -1) return Promise.resolve({ deletedWasActive: false });
      const [removed] = rows.splice(idx, 1);
      if (removed.is_active) {
        const fallback = rows
          .filter((r) => r.user_id === userId)
          .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
        if (fallback) fallback.is_active = true;
      }
      return Promise.resolve({ deletedWasActive: removed.is_active });
    },
  };
}

/** Creates an in-memory `WorkspaceDb` for unit/handler tests. */
export function createInMemoryWorkspaceDb(options?: {
  documents?: WorkspaceDocumentRow[];
  chunks?: MatchedChunkRow[];
}): WorkspaceDb {
  const docs = options?.documents ?? [];
  const chunks = options?.chunks ?? [];

  return {
    getLiveDocument(workspaceId, documentId) {
      const doc = docs.find(
        (d) => d.id === documentId && d.workspace_id === workspaceId && d.deleted_at === null,
      );
      return Promise.resolve(doc ?? null);
    },
    findLiveDocumentByTitle(workspaceId, titleQuery) {
      const lower = titleQuery.toLowerCase();
      const doc = docs.find(
        (d) =>
          d.workspace_id === workspaceId &&
          d.deleted_at === null &&
          d.title.toLowerCase().includes(lower),
      );
      return Promise.resolve(doc ?? null);
    },
    searchLiveDocuments(workspaceId, query, limit) {
      const lower = query.toLowerCase();
      const matched = docs
        .filter(
          (d) =>
            d.workspace_id === workspaceId &&
            d.deleted_at === null &&
            (d.title.toLowerCase().includes(lower) || d.content_md.toLowerCase().includes(lower)),
        )
        .slice(0, limit)
        .map(({ id, title, type, content_md }) => ({ id, title, type, content_md }));
      return Promise.resolve(matched);
    },
    matchDocumentChunks(_workspaceId, _queryEmbedding, _threshold, matchCount = 6) {
      return Promise.resolve(chunks.slice(0, matchCount));
    },
  };
}

/** Builds a complete `AiProxyDeps` test fixture with sensible defaults. */
export function createMockDeps(options?: {
  userId?: string | null;
  allowLocalEndpoints?: boolean;
  fetch?: typeof fetch;
  configStore?: AiConfigStore;
  db?: WorkspaceDb;
}): AiProxyDeps {
  const userId = options && "userId" in options ? options.userId : TEST_USER_ID;
  const db = options?.db ?? createInMemoryWorkspaceDb();

  return {
    encryptionKey: TEST_ENCRYPTION_KEY,
    allowLocalEndpoints: options?.allowLocalEndpoints ?? false,
    fetch: options?.fetch,
    configStore: options?.configStore ?? createInMemoryConfigStore(),
    authenticateUser(authHeader) {
      if (!userId || !authHeader?.startsWith("Bearer ")) {
        return Promise.resolve(null);
      }
      return Promise.resolve({ userId, db });
    },
  };
}

/** Creates a mock OpenAI-compatible JSON completion response for `/keys/test`. */
export function mockOpenAiCompletionFetch(status: number, body: unknown): typeof fetch {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
}

export type { ProviderId };
