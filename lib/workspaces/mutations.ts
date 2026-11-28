import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Single result shape for every workspace mutation: success is
 * `{ ok: true, id }` — the RPC-returned workspace uuid for create/join, the
 * touched workspace's id otherwise — and failure is `{ ok: false, error }`
 * carrying the raw supabase error object. Unlike DocumentMutationResult the
 * failure branch is NOT toUserMessage-mapped here: the workspace views render
 * the whitelisted message inline AND the raw Postgres message in the
 * technical-details block, so the mapping must stay at the display layer.
 */
export type WorkspaceMutationResult =
  | { ok: true; id: string | null }
  | { ok: false; error: { message: string; code?: string } };

/**
 * Creates a workspace via the create_workspace RPC (spec §2.6). The name
 * passes through raw — the RPC plus the workspace_name_valid CHECK own the
 * 1-60 guard, and the dialog relies on their mapped error text.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The workspace name as typed.
 * @returns `{ ok: true, id }` with the new workspace uuid, or the raw error.
 */
export async function createWorkspace(
  client: SupabaseClient,
  { name }: { name: string },
): Promise<WorkspaceMutationResult> {
  const { data, error } = await client.rpc("create_workspace", { p_name: name });
  if (error) return { ok: false, error };
  return { ok: true, id: (data as string | null) ?? null };
}

/**
 * Joins a workspace via the join_workspace RPC (spec §2.5). Callers own the
 * invite-code normalization: the sidebar dialog trims typed input, while the
 * /join page passes the URL code through untouched.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The invite code, exactly as the caller resolves it.
 * @returns `{ ok: true, id }` with the joined workspace uuid, or the raw error.
 */
export async function joinWorkspace(
  client: SupabaseClient,
  { inviteCode }: { inviteCode: string },
): Promise<WorkspaceMutationResult> {
  const { data, error } = await client.rpc("join_workspace", {
    p_invite_code: inviteCode,
  });
  if (error) return { ok: false, error };
  return { ok: true, id: (data as string | null) ?? null };
}

/**
 * Renames a workspace (spec §2.7 header): plain UPDATE on workspaces.name —
 * RLS restricts the write to the owner (column grant: name, deleted_at).
 * Trims like the callers did before extraction, so the wire payload is
 * byte-identical.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The workspace id and its new name as typed.
 * @returns `{ ok: true, id }` of the renamed workspace, or the raw error.
 */
export async function renameWorkspace(
  client: SupabaseClient,
  { id, name }: { id: string; name: string },
): Promise<WorkspaceMutationResult> {
  const { error } = await client
    .from("workspaces")
    .update({ name: name.trim() })
    .eq("id", id);

  if (error) return { ok: false, error };
  return { ok: true, id };
}

/**
 * Owner danger zone (spec §2.7): one-way soft delete via the
 * delete_workspace RPC; RLS restricts the call to the owner.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param id The workspace id to soft-delete.
 * @returns `{ ok: true, id }` of the deleted workspace, or the raw error.
 */
export async function deleteWorkspace(
  client: SupabaseClient,
  id: string,
): Promise<WorkspaceMutationResult> {
  const { error } = await client.rpc("delete_workspace", { ws: id });

  if (error) return { ok: false, error };
  return { ok: true, id };
}

/**
 * Owner action: remove a member via the remove_member RPC (spec §2.7); the
 * owner row shows no such control and the backend trigger rejects it anyway.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param input The workspace id and the member to remove.
 * @returns `{ ok: true, id }` of the workspace, or the raw error.
 */
export async function removeMember(
  client: SupabaseClient,
  { workspaceId, userId }: { workspaceId: string; userId: string },
): Promise<WorkspaceMutationResult> {
  const { error } = await client.rpc("remove_member", {
    ws: workspaceId,
    user_id: userId,
  });

  if (error) return { ok: false, error };
  return { ok: true, id: workspaceId };
}

/**
 * Member action: leave the workspace (spec §2.7) by deleting the caller's
 * own workspace_members row (RLS: non-owner rows only). The caller resolves
 * the signed-in user first — the signed-out case is an auth-state check, not
 * a workspace mutation.
 *
 * @param client The browser-side Supabase client (dependency injection).
 * @param workspaceId The workspace to leave.
 * @param userId The signed-in user's id.
 * @returns `{ ok: true, id }` of the workspace left, or the raw error.
 */
export async function leaveWorkspace(
  client: SupabaseClient,
  workspaceId: string,
  userId: string,
): Promise<WorkspaceMutationResult> {
  const { error } = await client
    .from("workspace_members")
    .delete()
    .eq("workspace_id", workspaceId)
    .eq("user_id", userId);

  if (error) return { ok: false, error };
  return { ok: true, id: workspaceId };
}
