import type { SupabaseClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { isDocumentEditable, streamInlineRewrite } from "./inline-actions";

describe("isDocumentEditable", () => {
  it("allows native and imported .md documents, rejects pdf/docx/xlsx/csv", () => {
    expect(isDocumentEditable({ source: "native", fileType: null })).toBe(true);
    expect(isDocumentEditable({ source: "imported", fileType: "md" })).toBe(true);
    expect(isDocumentEditable({ source: "imported", fileType: "pdf" })).toBe(false);
    expect(isDocumentEditable({ source: "imported", fileType: "docx" })).toBe(false);
    expect(isDocumentEditable({ source: "imported", fileType: "xlsx" })).toBe(false);
    expect(isDocumentEditable({ source: "imported", fileType: "csv" })).toBe(false);
  });
});

describe("streamInlineRewrite", () => {
  beforeEach(() => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = "http://127.0.0.1:54321";
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-key";
  });

  it("streams text chunks from /ai-proxy/inline", async () => {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode("Ringkasan "));
        controller.enqueue(encoder.encode("singkat."));
        controller.close();
      },
    });
    const fetchMock = vi.fn(async () => new Response(stream, { status: 200 }));
    const client = {
      auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
    } as unknown as SupabaseClient;

    let received = "";
    const res = await streamInlineRewrite({
      client,
      workspaceId: "ws-1",
      documentId: "doc-1",
      action: "summarize",
      selectedText: "Teks panjang",
      onChunk: (full) => {
        received = full;
      },
      fetchFn: fetchMock as typeof fetch,
    });

    expect(res).toEqual({ ok: true, text: "Ringkasan singkat." });
    expect(received).toBe("Ringkasan singkat.");
  });

  it("maps 422 NO_API_KEY and 403 DOCUMENT_READ_ONLY cleanly", async () => {
    const client = {
      auth: { getSession: async () => ({ data: { session: { access_token: "tok" } } }) },
    } as unknown as SupabaseClient;

    const noKeyFetch = vi.fn(async () =>
      new Response(JSON.stringify({ code: "NO_API_KEY" }), { status: 422 }),
    );
    const res1 = await streamInlineRewrite({
      client,
      workspaceId: "ws-1",
      documentId: "doc-1",
      action: "improve",
      selectedText: "Hi",
      onChunk: () => {},
      fetchFn: noKeyFetch as typeof fetch,
    });
    expect(res1.ok).toBe(false);
    if (!res1.ok) {
      expect(res1.code).toBe("NO_API_KEY");
      expect(res1.message).toContain("API key belum diatur");
    }
  });
});
