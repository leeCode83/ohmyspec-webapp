import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { backfillWorkspaceIndex, syncDocumentChunks } from "./rag-sync";

interface StoredChunk {
  chunk_index: number;
  content_hash: string;
}

function createMockSupabase(opts?: {
  existingChunks?: StoredChunk[];
  staleDocs?: Array<{ document_id: string; title: string; updated_at: string }>;
  docContents?: Record<string, string>;
  upsertError?: string;
}) {
  const upserted: Array<Record<string, unknown>> = [];
  const deletedGte: number[] = [];

  const client = {
    from(table: string) {
      if (table === "document_chunks") {
        return {
          select() {
            return {
              eq() {
                return Promise.resolve({
                  data: opts?.existingChunks ?? [],
                  error: null,
                });
              },
            };
          },
          upsert(rows: Array<Record<string, unknown>>) {
            if (opts?.upsertError) {
              return Promise.resolve({ error: { message: opts.upsertError } });
            }
            upserted.push(...rows);
            return Promise.resolve({ error: null });
          },
          delete() {
            return {
              eq() {
                return {
                  gte(_col: string, val: number) {
                    deletedGte.push(val);
                    return Promise.resolve({ error: null });
                  },
                };
              },
            };
          },
        };
      }
      if (table === "documents") {
        return {
          select() {
            return {
              eq(_col: string, id: string) {
                return {
                  maybeSingle() {
                    const md = opts?.docContents?.[id];
                    return Promise.resolve({
                      data: md !== undefined ? { content_md: md } : null,
                      error: null,
                    });
                  },
                };
              },
            };
          },
        };
      }
      throw new Error(`Unexpected table: ${table}`);
    },
    rpc(name: string) {
      if (name === "list_stale_documents_for_indexing") {
        return Promise.resolve({
          data: opts?.staleDocs ?? [],
          error: null,
        });
      }
      throw new Error(`Unexpected rpc: ${name}`);
    },
  } as unknown as SupabaseClient;

  return { client, upserted, deletedGte };
}

describe("syncDocumentChunks", () => {
  it("embeds and upserts all chunks on initial index", async () => {
    const { client, upserted, deletedGte } = createMockSupabase();
    const embedPassages = vi.fn(async (texts: string[]) =>
      texts.map(() => Array(384).fill(0.1)),
    );

    const res = await syncDocumentChunks({
      client,
      embedder: { embedPassages },
      documentId: "doc-1",
      workspaceId: "ws-1",
      contentMd: "# Intro\n\nHello world.\n\n# Details\n\nMore info.",
    });

    expect(res).toEqual({
      ok: true,
      embeddedCount: 2,
      skippedCount: 0,
      deletedCount: 0,
    });
    expect(embedPassages).toHaveBeenCalledTimes(1);
    expect(upserted).toHaveLength(2);
    expect(deletedGte).toEqual([]);
  });

  it("skips unchanged chunks and only re-embeds modified chunks", async () => {
    const { computeChunkHash } = await import("./chunker");
    const hash0 = await computeChunkHash("Intro", "Hello world.");

    const { client, upserted } = createMockSupabase({
      existingChunks: [
        { chunk_index: 0, content_hash: hash0 },
        { chunk_index: 1, content_hash: "old-hash" },
      ],
    });
    const embedPassages = vi.fn(async (texts: string[]) =>
      texts.map(() => Array(384).fill(0.2)),
    );

    const res = await syncDocumentChunks({
      client,
      embedder: { embedPassages },
      documentId: "doc-1",
      workspaceId: "ws-1",
      contentMd: "# Intro\n\nHello world.\n\n# Details\n\nUpdated info.",
    });

    expect(res.ok).toBe(true);
    expect(res.embeddedCount).toBe(1);
    expect(res.skippedCount).toBe(1);
    expect(embedPassages).toHaveBeenCalledWith(["Updated info."]);
    expect(upserted).toHaveLength(1);
    expect(upserted[0].chunk_index).toBe(1);
  });

  it("deletes trailing stale chunks when a document shrinks", async () => {
    const { client, deletedGte } = createMockSupabase({
      existingChunks: [
        { chunk_index: 0, content_hash: "h0" },
        { chunk_index: 1, content_hash: "h1" },
        { chunk_index: 2, content_hash: "h2" },
      ],
    });
    const embedPassages = vi.fn(async (texts: string[]) =>
      texts.map(() => Array(384).fill(0.1)),
    );

    const res = await syncDocumentChunks({
      client,
      embedder: { embedPassages },
      documentId: "doc-1",
      workspaceId: "ws-1",
      contentMd: "# Intro\n\nShort.",
    });

    expect(res.ok).toBe(true);
    expect(res.deletedCount).toBe(2);
    expect(deletedGte).toEqual([1]);
  });

  it("returns a graceful failure when upsert fails without throwing", async () => {
    const { client } = createMockSupabase({ upsertError: "RLS denied" });
    const embedPassages = vi.fn(async (texts: string[]) =>
      texts.map(() => Array(384).fill(0.1)),
    );

    const res = await syncDocumentChunks({
      client,
      embedder: { embedPassages },
      documentId: "doc-1",
      workspaceId: "ws-1",
      contentMd: "# Intro\n\nHello.",
    });

    expect(res.ok).toBe(false);
    expect(res.errorMessage).toContain("RLS denied");
  });
});

describe("backfillWorkspaceIndex", () => {
  it("indexes stale documents sequentially and reports progress", async () => {
    const { client } = createMockSupabase({
      staleDocs: [
        { document_id: "d1", title: "Spec A", updated_at: "2026-12-12T00:00:00Z" },
        { document_id: "d2", title: "Spec B", updated_at: "2026-12-12T00:00:00Z" },
      ],
      docContents: {
        d1: "# Spec A\n\nContent A.",
        d2: "# Spec B\n\nContent B.",
      },
    });
    const embedPassages = vi.fn(async (texts: string[]) =>
      texts.map(() => Array(384).fill(0.1)),
    );
    const progress: Array<[number, number, string]> = [];

    const res = await backfillWorkspaceIndex({
      client,
      embedder: { embedPassages },
      workspaceId: "ws-1",
      onProgress: (done, total, title) => progress.push([done, total, title]),
    });

    expect(res).toEqual({ ok: true, indexedDocs: 2, failedDocs: 0 });
    expect(progress).toEqual([
      [1, 2, "Spec A"],
      [2, 2, "Spec B"],
    ]);
  });
});
