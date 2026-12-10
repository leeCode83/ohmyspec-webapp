import type { SupabaseClient } from "@supabase/supabase-js";
import { toUserMessage } from "@/lib/auth/errors";
import type { DocumentType } from "./queries";

/**
 * Single result shape for every document mutation (spec §3): success is
 * `{ ok: true, id }` — the created document's id for createDocument, the
 * touched document's id for rename/delete — and failure is
 * `{ ok: false, message }` carrying the toUserMessage-mapped text.
 */
export type DocumentMutationResult =
  | { ok: true; id: string }
  | { ok: false; message: string };

/**
 * The client-side title guard shares its copy with the documents_title_valid
 * CHECK mapping: the message is derived through toUserMessage from the same
 * constraint, so obvious mistakes fail identically without a round-trip.
 */
export function titleGuardMessage(): string {
  return toUserMessage({
    code: "23514",
    message:
      'new row for relation "documents" violates check constraint "documents_title_valid"',
  });
}

/** Mirrors the documents_title_valid CHECK: 1-60 characters after trim. */
export function invalidTitle(title: string): boolean {
  const trimmed = title.trim();
  return trimmed.length === 0 || trimmed.length > 60;
}

/**
 * Creates a native document (spec §3). `contentMd` seeds the body from the
 * template picked in the create dialog (editor M2 decision 12; empty by
 * default). The title guard runs first and never touches the DB; the insert
 * then runs under the browser session, so RLS authorizes the membership.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The workspace, the document title, its type and initial body.
 * @returns `{ ok: true, id }` with the new document id, or the failure message.
 */
export async function createDocument(
  client: SupabaseClient,
  {
    workspaceId,
    title,
    type,
    contentMd = "",
  }: { workspaceId: string; title: string; type: DocumentType; contentMd?: string },
): Promise<DocumentMutationResult> {
  if (invalidTitle(title)) {
    return { ok: false, message: titleGuardMessage() };
  }
  const { data, error } = await client
    .from("documents")
    .insert({
      workspace_id: workspaceId,
      title: title.trim(),
      type,
      source: "native",
      content_md: contentMd,
    })
    .select("id")
    .single();

  if (error) return { ok: false, message: toUserMessage(error) };
  return { ok: true, id: data.id };
}

/**
 * Renames a document (spec §3). Same client-side title guard as
 * createDocument; soft-untouched fields are left alone.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The document id and its new title.
 * @returns `{ ok: true, id }` of the renamed document, or the failure message.
 */
export async function renameDocument(
  client: SupabaseClient,
  { id, title }: { id: string; title: string },
): Promise<DocumentMutationResult> {
  if (invalidTitle(title)) {
    return { ok: false, message: titleGuardMessage() };
  }
  const { error } = await client
    .from("documents")
    .update({ title: title.trim() })
    .eq("id", id);

  if (error) return { ok: false, message: toUserMessage(error) };
  return { ok: true, id };
}

/**
 * Soft-deletes a document by stamping deleted_at (spec §3); RLS scopes the
 * update. Zero affected rows (already deleted, or already absent) is still
 * success — the operation is idempotent.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param id The document id to soft-delete.
 * @returns `{ ok: true, id }` of the deleted document, or the failure message.
 */
export async function deleteDocument(
  client: SupabaseClient,
  id: string,
): Promise<DocumentMutationResult> {
  const { error } = await client
    .from("documents")
    .update({ deleted_at: new Date().toISOString() })
    .eq("id", id);

  if (error) return { ok: false, message: toUserMessage(error) };
  return { ok: true, id };
}
