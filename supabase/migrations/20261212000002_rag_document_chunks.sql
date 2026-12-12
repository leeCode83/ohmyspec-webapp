-- M3 Backend Topic 3: pgvector extension, document_chunks table,
-- cross-workspace integrity trigger, and SECURITY INVOKER RAG RPCs.

-- §1 — Enable pgvector in the extensions schema.
create extension if not exists vector with schema extensions;

-- §2 — Document chunks table (384-dim vectors from bge-small-en-v1.5-q8).
create table public.document_chunks (
  id              uuid primary key default gen_random_uuid(),
  document_id     uuid not null references public.documents(id) on delete cascade,
  workspace_id    uuid not null references public.workspaces(id) on delete cascade,
  chunk_index     integer not null check (chunk_index >= 0),
  heading_context text not null default '',
  chunk_text      text not null check (length(btrim(chunk_text)) between 1 and 8000),
  content_hash    text not null check (length(content_hash) > 0),
  embedding       extensions.vector(384) not null,
  embedding_model text not null default 'bge-small-en-v1.5-q8',
  updated_at      timestamptz not null default now(),

  unique (document_id, chunk_index)
);

create index document_chunks_embedding_hnsw_idx
  on public.document_chunks
  using hnsw (embedding extensions.vector_cosine_ops);

create index document_chunks_workspace_id_idx
  on public.document_chunks (workspace_id);

create index document_chunks_document_id_idx
  on public.document_chunks (document_id);

-- §3 — Cross-workspace integrity trigger: prevents attaching chunks to a
-- document under a different workspace_id.
create or replace function public.document_chunks_check_workspace()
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
    raise exception 'chunk workspace_id does not match parent document workspace_id'
      using errcode = '23514';
  end if;

  return new;
end;
$$;

create trigger document_chunks_check_workspace
  before insert or update on public.document_chunks
  for each row execute function public.document_chunks_check_workspace();

-- §4 — RLS: active workspace members may SELECT, INSERT, UPDATE, DELETE.
alter table public.document_chunks enable row level security;
alter table public.document_chunks force row level security;

create policy "members read workspace chunks" on public.document_chunks
  for select to authenticated
  using (public.is_active_member(workspace_id));

create policy "members insert workspace chunks" on public.document_chunks
  for insert to authenticated
  with check (public.is_active_member(workspace_id));

create policy "members update workspace chunks" on public.document_chunks
  for update to authenticated
  using (public.is_active_member(workspace_id))
  with check (public.is_active_member(workspace_id));

create policy "members delete workspace chunks" on public.document_chunks
  for delete to authenticated
  using (public.is_active_member(workspace_id));

-- §5 — Semantic search RPC (SECURITY INVOKER so RLS is enforced automatically).
create or replace function public.match_document_chunks(
  p_workspace_id    uuid,
  p_query_embedding extensions.vector(384),
  p_match_threshold float default 0.35,
  p_match_count     int default 6
)
returns table (
  chunk_id        uuid,
  document_id     uuid,
  document_title  text,
  document_type   text,
  heading_context text,
  chunk_text      text,
  similarity      float
)
language sql
security invoker
stable
set search_path = public, extensions
as $$
  select
    dc.id as chunk_id,
    dc.document_id,
    d.title as document_title,
    d.type as document_type,
    dc.heading_context,
    dc.chunk_text,
    (1 - (dc.embedding <=> p_query_embedding))::float as similarity
  from public.document_chunks dc
  join public.documents d on d.id = dc.document_id
  where d.deleted_at is null
    and d.workspace_id = p_workspace_id
    and dc.workspace_id = p_workspace_id
    and (1 - (dc.embedding <=> p_query_embedding)) >= p_match_threshold
  order by dc.embedding <=> p_query_embedding asc
  limit least(greatest(coalesce(p_match_count, 6), 1), 20);
$$;

revoke execute on function public.match_document_chunks(uuid, extensions.vector, float, int) from public;
grant execute on function public.match_document_chunks(uuid, extensions.vector, float, int) to authenticated;

-- §6 — Staleness-discovery RPC for lazy RAG backfill of pre-M3 documents.
create or replace function public.list_stale_documents_for_indexing(p_workspace_id uuid)
returns table (
  document_id uuid,
  title       text,
  updated_at  timestamptz
)
language sql
security invoker
stable
set search_path = public
as $$
  select
    d.id as document_id,
    d.title,
    d.updated_at
  from public.documents d
  where d.workspace_id = p_workspace_id
    and d.deleted_at is null
    and length(btrim(d.content_md)) > 0
    and (
      not exists (
        select 1 from public.document_chunks dc
        where dc.document_id = d.id
      )
      or (
        select max(dc.updated_at) from public.document_chunks dc
        where dc.document_id = d.id
      ) < d.updated_at
      or exists (
        select 1 from public.document_chunks dc
        where dc.document_id = d.id
          and dc.embedding_model <> 'bge-small-en-v1.5-q8'
      )
    )
  order by d.updated_at desc;
$$;

revoke execute on function public.list_stale_documents_for_indexing(uuid) from public;
grant execute on function public.list_stale_documents_for_indexing(uuid) to authenticated;
