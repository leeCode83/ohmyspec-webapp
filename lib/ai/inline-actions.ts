/**
 * Editability rule and streaming client for CodeMirror inline AI quick actions.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { getAiProxyUrl, getSessionHeaders, toAiUserMessage } from "./errors";

/** Canonical five inline quick-action identifiers supported by `/ai-proxy/inline`. */
export type InlineActionId =
  | "summarize"
  | "expand"
  | "improve"
  | "to_table"
  | "to_acceptance_criteria";

/** Ordered UI metadata for the five Edit-mode selection toolbar actions. */
export const INLINE_ACTIONS: ReadonlyArray<{ id: InlineActionId; label: string }> = [
  { id: "summarize", label: "Ringkas" },
  { id: "expand", label: "Perluas" },
  { id: "improve", label: "Perbaiki" },
  { id: "to_table", label: "Ubah ke tabel" },
  { id: "to_acceptance_criteria", label: "Kriteria penerimaan" },
];

/**
 * Canonical M2/M3 editability rule: a document is editable iff it is native
 * or an imported `.md` file.
 */
export function isDocumentEditable(doc: {
  source: "native" | "imported";
  fileType: string | null;
}): boolean {
  return doc.source === "native" || (doc.source === "imported" && doc.fileType === "md");
}

/**
 * Streams an inline markdown rewrite from `POST /ai-proxy/inline`.
 */
export async function streamInlineRewrite(params: {
  client: SupabaseClient;
  workspaceId: string;
  documentId: string;
  action: InlineActionId;
  selectedText: string;
  surroundingContext?: string;
  signal?: AbortSignal;
  onChunk: (accumulatedText: string) => void;
  fetchFn?: typeof fetch;
}): Promise<
  | { ok: true; text: string }
  | { ok: false; code?: string; message: string }
> {
  const fetchImpl = params.fetchFn ?? fetch;

  try {
    const authHeaders = await getSessionHeaders(params.client);
    const res = await fetchImpl(getAiProxyUrl("/inline"), {
      method: "POST",
      headers: {
        ...authHeaders,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        workspaceId: params.workspaceId,
        documentId: params.documentId,
        action: params.action,
        selectedText: params.selectedText,
        surroundingContext: params.surroundingContext,
      }),
      signal: params.signal,
    });

    if (!res.ok) {
      let code: string | undefined;
      let msg: string | undefined;
      try {
        const errBody = (await res.json()) as Record<string, unknown>;
        code = typeof errBody.code === "string" ? errBody.code : undefined;
        msg = typeof errBody.message === "string" ? errBody.message : undefined;
      } catch {
        // Ignore non-JSON error bodies.
      }
      return { ok: false, code, message: toAiUserMessage(code, msg) };
    }

    if (!res.body) {
      const text = await res.text();
      params.onChunk(text);
      return { ok: true, text };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let accumulated = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      accumulated += decoder.decode(value, { stream: true });
      params.onChunk(accumulated);
    }
    accumulated += decoder.decode();
    params.onChunk(accumulated);

    return { ok: true, text: accumulated };
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      return { ok: false, code: "ABORTED", message: "Dihentikan." };
    }
    return {
      ok: false,
      message: toAiUserMessage(
        "UPSTREAM_ERROR",
        error instanceof Error ? error.message : undefined,
      ),
    };
  }
}
