/**
 * Incremental RAG index synchronization and workspace backfill for `document_chunks`.
 * Embeds only new or changed chunks (by SHA-256 `content_hash`) and degrades
 * gracefully so indexing failures never block editing or chatting.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { chunkMarkdown } from "./chunker";
import type { EmbedderBridge } from "./embedder-bridge";

const EMBEDDING_MODEL = "bge-small-en-v1.5-q8";

/** Result summary returned by {@link syncDocumentChunks}. */
export interface RagSyncResult {
  ok: boolean;
  embeddedCount: number;
  skippedCount: number;
  deletedCount: number;
  errorMessage?: string;
}

/**
 * Incrementally synchronizes `document_chunks` for a single document:
 * chunks `contentMd`, compares `(chunk_index, content_hash)` with existing
 * rows, embeds only changed/new chunks, upserts them, and deletes trailing
 * stale chunks if the document shrank.
 */
export async function syncDocumentChunks(params: {
  client: SupabaseClient;
  embedder: Pick<EmbedderBridge, "embedPassages">;
  documentId: string;
  workspaceId: string;
  contentMd: string;
}): Promise<RagSyncResult> {
  const { client, embedder, documentId, workspaceId, contentMd } = params;

  try {
    const chunks = await chunkMarkdown(contentMd);

    const { data: existingRows, error: fetchError } = await client
      .from("document_chunks")
      .select("chunk_index, content_hash")
      .eq("document_id", documentId);

    if (fetchError) {
      return {
        ok: false,
        embeddedCount: 0,
        skippedCount: 0,
        deletedCount: 0,
        errorMessage: fetchError.message,
      };
    }

    const existing = (existingRows ?? []) as Array<{
      chunk_index: number;
      content_hash: string;
    }>;
    const hashByIndex = new Map(existing.map((r) => [r.chunk_index, r.content_hash]));

    const toEmbed = chunks.filter(
      (chunk) => hashByIndex.get(chunk.chunkIndex) !== chunk.contentHash,
    );
    const skippedCount = chunks.length - toEmbed.length;

    if (toEmbed.length > 0) {
      const vectors = await embedder.embedPassages(toEmbed.map((c) => c.chunkText));
      const rows = toEmbed.map((chunk, i) => ({
        document_id: documentId,
        workspace_id: workspaceId,
        chunk_index: chunk.chunkIndex,
        heading_context: chunk.headingContext,
        chunk_text: chunk.chunkText,
        content_hash: chunk.contentHash,
        embedding: JSON.stringify(vectors[i]),
        embedding_model: EMBEDDING_MODEL,
        updated_at: new Date().toISOString(),
      }));

      const { error: upsertError } = await client
        .from("document_chunks")
        .upsert(rows, { onConflict: "document_id,chunk_index" });

      if (upsertError) {
        return {
          ok: false,
          embeddedCount: 0,
          skippedCount,
          deletedCount: 0,
          errorMessage: upsertError.message,
        };
      }
    }

    const trailingCount = existing.filter((r) => r.chunk_index >= chunks.length).length;
    if (trailingCount > 0) {
      const { error: deleteError } = await client
        .from("document_chunks")
        .delete()
        .eq("document_id", documentId)
        .gte("chunk_index", chunks.length);

      if (deleteError) {
        return {
          ok: false,
          embeddedCount: toEmbed.length,
          skippedCount,
          deletedCount: 0,
          errorMessage: deleteError.message,
        };
      }
    }

    return {
      ok: true,
      embeddedCount: toEmbed.length,
      skippedCount,
      deletedCount: trailingCount,
    };
  } catch (error) {
    return {
      ok: false,
      embeddedCount: 0,
      skippedCount: 0,
      deletedCount: 0,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Discovers unindexed or stale live documents in `workspaceId` via
 * `list_stale_documents_for_indexing` and indexes them sequentially.
 */
export async function backfillWorkspaceIndex(params: {
  client: SupabaseClient;
  embedder: Pick<EmbedderBridge, "embedPassages">;
  workspaceId: string;
  onProgress?: (done: number, total: number, title: string) => void;
}): Promise<{ ok: boolean; indexedDocs: number; failedDocs: number }> {
  const { client, embedder, workspaceId, onProgress } = params;

  try {
    const { data, error } = await client.rpc("list_stale_documents_for_indexing", {
      p_workspace_id: workspaceId,
    });

    if (error || !Array.isArray(data)) {
      return { ok: false, indexedDocs: 0, failedDocs: 0 };
    }

    const staleDocs = data as Array<{
      document_id: string;
      title: string;
      updated_at: string;
    }>;

    let indexedDocs = 0;
    let failedDocs = 0;

    for (let i = 0; i < staleDocs.length; i++) {
      const item = staleDocs[i];
      onProgress?.(i + 1, staleDocs.length, item.title);

      const { data: docRow } = await client
        .from("documents")
        .select("content_md")
        .eq("id", item.document_id)
        .maybeSingle();

      const contentMd = (docRow as { content_md?: string } | null)?.content_md;
      if (!contentMd || contentMd.trim().length === 0) {
        continue;
      }

      const res = await syncDocumentChunks({
        client,
        embedder,
        documentId: item.document_id,
        workspaceId,
        contentMd,
      });

      if (res.ok) indexedDocs++;
      else failedDocs++;
    }

    return { ok: failedDocs === 0, indexedDocs, failedDocs };
  } catch {
    return { ok: false, indexedDocs: 0, failedDocs: 0 };
  }
}
