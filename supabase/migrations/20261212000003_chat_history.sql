-- M3 Backend Topic 4: Private per-user chat_threads and chat_messages.
-- Every thread and message is strictly scoped to (workspace_id, user_id, document_id)
-- so members — including workspace Owners — never see each other's chats.

-- §1 — chat_threads
create table public.chat_threads (
  id           uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  document_id  uuid not null references public.documents(id) on delete cascade,
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title        text not null check (length(btrim(title)) between 1 and 120),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index chat_threads_lookup_idx
  on public.chat_threads (workspace_id, user_id, document_id, updated_at desc);

-- Integrity trigger: verifies document_id belongs to workspace_id.
create or replace function public.chat_threads_check_document()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_doc_workspace uuid;
begin
  select workspace_id into v_doc_workspace
  from public.documents
  where id = new.document_id;

  if v_doc_workspace is null or v_doc_workspace <> new.workspace_id then
    raise exception 'chat thread document_id does not belong to workspace_id'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger chat_threads_check_document
  before insert or update on public.chat_threads
  for each row execute function public.chat_threads_check_document();

alter table public.chat_threads enable row level security;
alter table public.chat_threads force row level security;

create policy "users read own chat threads" on public.chat_threads
  for select to authenticated
  using (user_id = auth.uid() and public.is_active_member(workspace_id));

create policy "users insert own chat threads" on public.chat_threads
  for insert to authenticated
  with check (user_id = auth.uid() and public.is_active_member(workspace_id));

create policy "users update own chat threads" on public.chat_threads
  for update to authenticated
  using (user_id = auth.uid() and public.is_active_member(workspace_id))
  with check (user_id = auth.uid() and public.is_active_member(workspace_id));

create policy "users delete own chat threads" on public.chat_threads
  for delete to authenticated
  using (user_id = auth.uid() and public.is_active_member(workspace_id));

-- Lock down updates to title and updated_at only (prevents user_id/workspace_id reassignment).
revoke update on public.chat_threads from authenticated;
grant update (title, updated_at) on public.chat_threads to authenticated;

-- §2 — chat_messages
create table public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  thread_id  uuid not null references public.chat_threads(id) on delete cascade,
  role       text not null check (role in ('user', 'assistant', 'tool')),
  content    text not null default '',
  parts      jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index chat_messages_thread_idx
  on public.chat_messages (thread_id, created_at asc);

-- Bump parent thread updated_at on every inserted message so threads stay newest-first.
create or replace function public.chat_messages_touch_thread()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.chat_threads
  set updated_at = now()
  where id = new.thread_id;
  return new;
end;
$$;

create trigger chat_messages_touch_thread
  after insert on public.chat_messages
  for each row execute function public.chat_messages_touch_thread();

alter table public.chat_messages enable row level security;
alter table public.chat_messages force row level security;

create policy "users read own chat messages" on public.chat_messages
  for select to authenticated
  using (
    exists (
      select 1 from public.chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and public.is_active_member(t.workspace_id)
    )
  );

create policy "users insert own chat messages" on public.chat_messages
  for insert to authenticated
  with check (
    exists (
      select 1 from public.chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and public.is_active_member(t.workspace_id)
    )
  );

create policy "users update own chat messages" on public.chat_messages
  for update to authenticated
  using (
    exists (
      select 1 from public.chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and public.is_active_member(t.workspace_id)
    )
  )
  with check (
    exists (
      select 1 from public.chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and public.is_active_member(t.workspace_id)
    )
  );

create policy "users delete own chat messages" on public.chat_messages
  for delete to authenticated
  using (
    exists (
      select 1 from public.chat_threads t
      where t.id = thread_id
        and t.user_id = auth.uid()
        and public.is_active_member(t.workspace_id)
    )
  );

-- Lock down updates to parts and content (for recording proposal confirmation outcomes).
revoke update on public.chat_messages from authenticated;
grant update (parts, content) on public.chat_messages to authenticated;
