import { createClient } from "@/lib/supabase/server";

/** Document types allowed by the documents.type CHECK (document CRUD spec §2). */
export type DocumentType = "spec" | "urs" | "plan" | "tasks" | "diagram" | "blank";

/** A document as listed on the dashboard or a workspace page. */
export interface DocumentSummary {
  id: string;
  title: string;
  type: DocumentType;
  updatedAt: string;
  workspaceId: string;
  workspaceName: string;
}

/** A single document as shown on /d/[id]: the summary plus its markdown body. */
export interface DocumentDetail extends DocumentSummary {
  contentMd: string;
}

const DOCUMENT_COLUMNS =
  "id, title, type, updated_at, workspace_id, workspaces!inner(name)";

/**
 * Normalizes one PostgREST row into a DocumentSummary, flattening the
 * many-to-one `workspaces` embed that supabase-js' untyped inference models
 * as an array but PostgREST returns as a single object (same quirk as
 * workspace_members → workspaces).
 */
function toSummary(
  row: {
    id: string;
    title: string;
    type: string;
    updated_at: string;
    workspace_id: string;
    workspaces: { name: string } | Array<{ name: string }>;
  },
): DocumentSummary {
  const workspace = Array.isArray(row.workspaces)
    ? row.workspaces[0]
    : row.workspaces;
  return {
    id: row.id,
    title: row.title,
    type: row.type as DocumentType,
    updatedAt: row.updated_at,
    workspaceId: row.workspace_id,
    workspaceName: workspace.name,
  };
}

/**
 * Lists the caller's live documents across all workspaces, most recently
 * touched first (spec §3: the documents_touch trigger keeps recency
 * accurate). Reads through the cookies-based server client, so every row
 * is already RLS-scoped to the caller. Explicit columns only — never
 * `select *` (audit F1).
 *
 * @param limit Maximum number of documents to return.
 * @returns Documents ordered by updated_at desc; empty when none exist.
 */
export async function getRecentDocuments(limit = 8): Promise<DocumentSummary[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return []; // proxy.ts normally prevents this; defensive

  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .is("deleted_at", null)
    .order("updated_at", { ascending: false })
    .limit(limit);

  if (error) throw error;

  return (data ?? []).map(toSummary);
}

/**
 * Lists one workspace's live documents, most recently touched first.
 * Same RLS-scoped read as getRecentDocuments; membership in the workspace
 * is implied by RLS (is_active_member).
 *
 * @param workspaceId The workspace whose documents to list.
 * @returns Documents ordered by updated_at desc; empty when none exist.
 */
export async function getWorkspaceDocuments(
  workspaceId: string,
): Promise<DocumentSummary[]> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return []; // proxy.ts normally prevents this; defensive

  const { data, error } = await supabase
    .from("documents")
    .select(DOCUMENT_COLUMNS)
    .is("deleted_at", null)
    .eq("workspace_id", workspaceId)
    .order("updated_at", { ascending: false });

  if (error) throw error;

  return (data ?? []).map(toSummary);
}

/**
 * Fetches one live document with its workspace name and markdown body
 * (spec §3). Absent or soft-deleted rows (RLS hides those) yield null —
 * callers notFound().
 *
 * @param id The document id.
 * @returns The document detail, or null when it does not exist for the caller.
 */
export async function getDocument(id: string): Promise<DocumentDetail | null> {
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("documents")
    .select(`${DOCUMENT_COLUMNS}, content_md`)
    .is("deleted_at", null)
    .eq("id", id)
    .limit(1)
    .maybeSingle();

  if (error) throw error;

  return data
    ? { ...toSummary(data), contentMd: data.content_md ?? "" }
    : null;
}
