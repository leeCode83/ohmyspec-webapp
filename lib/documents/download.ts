import type { SupabaseClient } from "@supabase/supabase-js";
import { toUserMessage } from "@/lib/auth/errors";

/** The storage bucket holding untouched imported originals (import spec §2). */
export const IMPORTS_BUCKET = "imports";

/**
 * Extracts the file name the user uploaded from its storage path, i.e. the
 * last non-empty path segment (so a trailing slash cannot yield "").
 *
 * @param storagePath The documents.storage_path value, e.g.
 *   "imports/ws-1/doc-1/sample.xlsx".
 * @returns The original file name, e.g. "sample.xlsx"; "" for degenerate
 *   paths made only of separators.
 */
export function originalFileName(storagePath: string): string {
  const segments = storagePath.split("/").filter((segment) => segment !== "");
  return segments[segments.length - 1] ?? "";
}

/**
 * Downloads the untouched original of an imported document from the
 * "imports" bucket through the RLS-scoped storage client (import spec §2:
 * the object path already encodes workspace/document ids, and bucket RLS
 * gates access). Storage errors are mapped through toUserMessage so the
 * caller can render them inline, mirroring the mutations seam.
 *
 * @param client The Supabase client (browser client from the UI).
 * @param storagePath The documents.storage_path value of the imported row.
 * @returns The original file's blob on success, or a user-ready error
 *   message on failure.
 */
export async function downloadImportedOriginal(
  client: SupabaseClient,
  storagePath: string,
): Promise<{ ok: true; blob: Blob } | { ok: false; message: string }> {
  const { data, error } = await client.storage
    .from(IMPORTS_BUCKET)
    .download(storagePath);

  if (error || !data) {
    return { ok: false, message: toUserMessage(error) };
  }
  return { ok: true, blob: data };
}

/**
 * Derives the `.md` file name for a native document download (editor M2
 * decision 14): the title, lowercased, with anything outside letters,
 * numbers, dashes and underscores collapsed to single dashes. Falls back
 * to "dokumen" so a pathological title still downloads a usable file.
 *
 * @param title The document title.
 * @returns A file name ending in ".md".
 */
export function markdownFileName(title: string): string {
  const base = title
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
  return `${base || "dokumen"}.md`;
}

/** Wraps markdown content in a text/markdown Blob for the browser download. */
export function markdownBlob(contentMd: string): Blob {
  return new Blob([contentMd], { type: "text/markdown;charset=utf-8" });
}
