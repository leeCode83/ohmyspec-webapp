-- Editor M2 backend delta (spec docs/specs/frontend/2026-12-09-editor-m2-design.md):
-- 1) Realtime `postgres_changes` UPDATE payloads for the document row carry
--    the full row by default replica identity, which is all the "X is
--    editing" / soft-delete banners need. One line subscribes the table.
-- 2) DELETE now means purge: soft delete is an UPDATE of deleted_at (already
--    granted to members), so only the Owner may permanently remove a row
--    (and its stored original). The policy is the single gate — purge order
--    is row DELETE first, then Storage remove.

alter publication supabase_realtime add table public.documents;

-- Owner check mirrors is_active_member: SECURITY DEFINER so the inner
-- workspace_members read is not subject to its own RLS inside the policy.
create or replace function public.is_workspace_owner(ws uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.workspace_members m
    join public.workspaces w on w.id = m.workspace_id
    where m.workspace_id = ws
      and m.user_id = auth.uid()
      and m.role = 'owner'
      and w.deleted_at is null
  );
$$;

revoke execute on function public.is_workspace_owner(uuid) from public;
grant execute on function public.is_workspace_owner(uuid) to authenticated;

drop policy "members delete workspace documents" on public.documents;
create policy "owners purge workspace documents" on public.documents
  for delete to authenticated
  using (public.is_workspace_owner(workspace_id));
