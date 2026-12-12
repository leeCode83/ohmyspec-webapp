import type { ProviderId } from "./providers.ts";

/** Persisted row shape in `public.user_ai_configs` (server-only). */
export interface UserAiConfigRow {
  id: string;
  user_id: string;
  provider: ProviderId;
  label: string | null;
  base_url: string | null;
  default_model: string;
  encrypted_api_key: string;
  key_hint: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** Sanitized BYOK config metadata safe to return to the browser. */
export interface PublicAiConfig {
  provider: ProviderId;
  label: string | null;
  baseUrl: string | null;
  defaultModel: string;
  keyHint: string;
  isActive: boolean;
  updatedAt: string;
}

/** Document row fields needed by `/chat`, `/inline`, and `read_document`. */
export interface WorkspaceDocumentRow {
  id: string;
  workspace_id: string;
  title: string;
  type: string;
  source: "native" | "imported";
  file_type: "md" | "docx" | "pdf" | "xlsx" | "csv" | null;
  version: number;
  content_md: string;
  deleted_at: string | null;
}

/** Semantic search result row returned by `match_document_chunks`. */
export interface MatchedChunkRow {
  chunk_id: string;
  document_id: string;
  document_title: string;
  document_type: string;
  heading_context: string;
  chunk_text: string;
  similarity: number;
}

/** Server-only store interface for `user_ai_configs` (backed by `service_role`). */
export interface AiConfigStore {
  listByUser(userId: string): Promise<UserAiConfigRow[]>;
  getByUserAndProvider(userId: string, provider: ProviderId): Promise<UserAiConfigRow | null>;
  getActiveByUser(userId: string): Promise<UserAiConfigRow | null>;
  upsertConfig(input: {
    userId: string;
    provider: ProviderId;
    label: string | null;
    baseUrl: string | null;
    defaultModel: string;
    encryptedApiKey: string;
    keyHint: string;
    isActive: boolean;
  }): Promise<UserAiConfigRow>;
  setActiveProvider(
    userId: string,
    provider: ProviderId,
    defaultModel?: string,
  ): Promise<UserAiConfigRow | null>;
  deleteByUserAndProvider(
    userId: string,
    provider: ProviderId,
  ): Promise<{ deletedWasActive: boolean }>;
}

/** RLS-enforced workspace/document database interface (backed by caller JWT). */
export interface WorkspaceDb {
  getLiveDocument(
    workspaceId: string,
    documentId: string,
  ): Promise<WorkspaceDocumentRow | null>;
  findLiveDocumentByTitle(
    workspaceId: string,
    titleQuery: string,
  ): Promise<WorkspaceDocumentRow | null>;
  searchLiveDocuments(
    workspaceId: string,
    query: string,
    limit: number,
  ): Promise<Array<Pick<WorkspaceDocumentRow, "id" | "title" | "type" | "content_md">>>;
  matchDocumentChunks(
    workspaceId: string,
    queryEmbedding: number[],
    matchThreshold?: number,
    matchCount?: number,
  ): Promise<MatchedChunkRow[]>;
}

/** Authenticated caller context resolved from the Supabase JWT. */
export interface AuthenticatedCaller {
  userId: string;
  db: WorkspaceDb;
}

/** Dependency bundle injected into `handleAiProxyRequest` for testability. */
export interface AiProxyDeps {
  encryptionKey: string;
  allowLocalEndpoints: boolean;
  fetch?: typeof fetch;
  authenticateUser(authHeader: string | null): Promise<AuthenticatedCaller | null>;
  configStore: AiConfigStore;
}
