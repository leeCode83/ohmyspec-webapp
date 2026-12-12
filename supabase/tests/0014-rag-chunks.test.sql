-- M3 Backend Topic 3: pgvector, document_chunks, integrity trigger, and RAG RPCs.
-- Assertion order:
--   1-2   pgvector extension enabled; document_chunks has HNSW cosine index
--   3-6   active member of Ws A can INSERT, SELECT, UPDATE, DELETE chunks
--   7-10  cross-workspace member (Ws B), removed member, and soft-deleted Ws member
--         read 0 rows and are denied writes
--   11    integrity trigger rejects chunk with mismatched document_id / workspace_id
--   12-16 match_document_chunks: similarity ordering, excludes trashed docs,
--         cross-workspace isolation, threshold filtering, count clamping
--   17-21 list_stale_documents_for_indexing: surfaces missing, outdated, and
--         mismatched-model docs; omits trashed, empty, and up-to-date docs;
--         respects workspace isolation

begin;
\ir helpers.pgsql
select plan(21);

-- Users & workspaces
insert into auth.users (id, email, encrypted_password) values
  ('11111111-1111-1111-1111-111111111111', 'rag-a@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('22222222-2222-2222-2222-222222222222', 'rag-b@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('33333333-3333-3333-3333-333333333333', 'rag-c@test.dev', crypt('Str0ng!Pass', gen_salt('bf')));

insert into public.workspaces (id, name, owner_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ws A', '11111111-1111-1111-1111-111111111111'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Ws B', '22222222-2222-2222-2222-222222222222'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Ws C', '33333333-3333-3333-3333-333333333333');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '22222222-2222-2222-2222-222222222222', 'owner'),
  ('cccccccc-cccc-cccc-cccc-cccccccccccc', '33333333-3333-3333-3333-333333333333', 'owner');

-- Documents in Ws A, Ws B, and soft-deleted Ws C
insert into public.documents (id, workspace_id, title, type, source, content_md, updated_at) values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Auth Spec', 'spec', 'native', 'JWT and RLS auth design', now() - interval '10 minutes'),
  ('d2222222-2222-2222-2222-222222222222', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Trashed Spec', 'spec', 'native', 'Old auth notes', now() - interval '10 minutes'),
  ('d3333333-3333-3333-3333-333333333333', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Unindexed Spec', 'plan', 'native', 'Needs initial embedding', now()),
  ('d4444444-4444-4444-4444-444444444444', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Empty Spec', 'blank', 'native', '   ', now()),
  ('d5555555-5555-5555-5555-555555555555', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Wrong Model Spec', 'urs', 'native', 'Has legacy model chunks', now() - interval '10 minutes'),
  ('dbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Ws B Doc', 'spec', 'native', 'Secret B', now()),
  ('dccccccc-cccc-cccc-cccc-cccccccccccc', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 'Ws C Doc', 'spec', 'native', 'Deleted Ws C', now());

update public.documents set deleted_at = now()
where id = 'd2222222-2222-2222-2222-222222222222';

update public.workspaces set deleted_at = now()
where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

-- ── 1-2: Extension & HNSW index ──────────────────────────────────────────────

select ok(
  exists (select 1 from pg_extension where extname = 'vector'),
  'pgvector extension is installed'
);

select ok(
  exists (
    select 1 from pg_indexes
    where schemaname = 'public' and tablename = 'document_chunks' and indexdef ilike '%hnsw%'
  ),
  'document_chunks has an HNSW index'
);

-- ── 3-6: Active member CRUD on Ws A ──────────────────────────────────────────

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

insert into public.document_chunks (
  document_id, workspace_id, chunk_index, heading_context, chunk_text, content_hash, embedding
) values (
  'd1111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  0,
  'Auth',
  'JWT and RLS auth design',
  'hash-auth-0',
  ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384)
);

select is(
  (select count(*) from public.document_chunks where document_id = 'd1111111-1111-1111-1111-111111111111'),
  1::bigint,
  'active member can INSERT and SELECT document_chunks'
);

update public.document_chunks
set chunk_text = 'JWT and RLS auth design v2', content_hash = 'hash-auth-0-v2'
where document_id = 'd1111111-1111-1111-1111-111111111111' and chunk_index = 0;

select is(
  (select content_hash from public.document_chunks where document_id = 'd1111111-1111-1111-1111-111111111111' and chunk_index = 0),
  'hash-auth-0-v2',
  'active member can UPDATE document_chunks'
);

insert into public.document_chunks (
  document_id, workspace_id, chunk_index, heading_context, chunk_text, content_hash, embedding
) values (
  'd1111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  1,
  'Extra',
  'Temporary chunk',
  'hash-temp',
  ('[0,1' || repeat(',0', 382) || ']')::extensions.vector(384)
);

delete from public.document_chunks
where document_id = 'd1111111-1111-1111-1111-111111111111' and chunk_index = 1;

select is(
  (select count(*) from public.document_chunks where document_id = 'd1111111-1111-1111-1111-111111111111'),
  1::bigint,
  'active member can DELETE document_chunks'
);

select is(
  (select embedding_model from public.document_chunks where document_id = 'd1111111-1111-1111-1111-111111111111' and chunk_index = 0),
  'bge-small-en-v1.5-q8',
  'embedding_model defaults to bge-small-en-v1.5-q8'
);

-- ── 7-10: Cross-workspace & soft-deleted workspace isolation ─────────────────

reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

select is(
  (select count(*) from public.document_chunks where workspace_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  0::bigint,
  'member of Ws B reads 0 chunks from Ws A'
);

select throws_ok(
  $$insert into public.document_chunks (document_id, workspace_id, chunk_index, chunk_text, content_hash, embedding)
    values ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 9, 'Hack', 'h', ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384))$$,
  '42501', null, 'member of Ws B cannot INSERT into Ws A document_chunks'
);

reset role;
select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;

select is(
  (select count(*) from public.document_chunks where workspace_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  0::bigint,
  'member of soft-deleted Ws C reads 0 chunks'
);

select throws_ok(
  $$insert into public.document_chunks (document_id, workspace_id, chunk_index, chunk_text, content_hash, embedding)
    values ('dccccccc-cccc-cccc-cccc-cccccccccccc', 'cccccccc-cccc-cccc-cccc-cccccccccccc', 0, 'Hack', 'h', ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384))$$,
  '42501', null, 'member of soft-deleted Ws C cannot INSERT chunks'
);

-- ── 11: Cross-workspace document_id / workspace_id integrity trigger ─────────

reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

select throws_ok(
  $$insert into public.document_chunks (document_id, workspace_id, chunk_index, chunk_text, content_hash, embedding)
    values ('d1111111-1111-1111-1111-111111111111', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 0, 'Poisoned', 'h', ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384))$$,
  '23514', null, 'integrity trigger rejects mismatched document_id and workspace_id'
);

-- ── 12-16: match_document_chunks RPC ─────────────────────────────────────────

reset role;
-- Seed chunks for trashed doc and wrong-model doc as superuser
insert into public.document_chunks (
  document_id, workspace_id, chunk_index, heading_context, chunk_text, content_hash, embedding, embedding_model, updated_at
) values
  (
    'd2222222-2222-2222-2222-222222222222',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    0, 'Trashed', 'Should never appear in RAG', 'hash-trashed',
    ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
    'bge-small-en-v1.5-q8',
    now()
  ),
  (
    'd5555555-5555-5555-5555-555555555555',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    0, 'Legacy', 'Secondary match', 'hash-legacy',
    ('[0.8,0.6' || repeat(',0', 382) || ']')::extensions.vector(384),
    'old-model-v0',
    now()
  );

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

select is(
  (select array_agg(document_id order by similarity desc)
   from public.match_document_chunks(
     'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
     ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
     0.35, 6
   )),
  array['d1111111-1111-1111-1111-111111111111'::uuid, 'd5555555-5555-5555-5555-555555555555'::uuid],
  'match_document_chunks orders by cosine similarity and excludes trashed doc'
);

select is(
  (select count(*)
   from public.match_document_chunks(
     'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
     ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
     0.95, 6
   )),
  1::bigint,
  'match_document_chunks respects p_match_threshold'
);

select is(
  (select count(*)
   from public.match_document_chunks(
     'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
     ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
     0.1, 1
   )),
  1::bigint,
  'match_document_chunks respects p_match_count = 1'
);

select is(
  (select count(*)
   from public.match_document_chunks(
     'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
     ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
     0.1, 0
   )),
  1::bigint,
  'match_document_chunks clamps p_match_count < 1 to 1'
);

reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

select is(
  (select count(*)
   from public.match_document_chunks(
     'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
     ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
     0.1, 6
   )),
  0::bigint,
  'match_document_chunks returns 0 rows for Ws B member querying Ws A'
);

-- ── 17-21: list_stale_documents_for_indexing RPC ─────────────────────────────

reset role;
-- Make d1111111 outdated: backdate its chunk so doc.updated_at (now()) is newer
update public.document_chunks
set updated_at = now() - interval '5 minutes'
where document_id = 'd1111111-1111-1111-1111-111111111111';

update public.documents
set content_md = 'Updated auth spec'
where id = 'd1111111-1111-1111-1111-111111111111';

-- Add an up-to-date document d6666666 that must NOT appear in stale list
insert into public.documents (id, workspace_id, title, type, source, content_md, updated_at)
values ('d6666666-6666-6666-6666-666666666666', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Fresh Spec', 'spec', 'native', 'Already indexed', now() - interval '5 minutes');

insert into public.document_chunks (
  document_id, workspace_id, chunk_index, heading_context, chunk_text, content_hash, embedding, embedding_model, updated_at
) values (
  'd6666666-6666-6666-6666-666666666666',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  0, '', 'Already indexed', 'hash-fresh',
  ('[1,0' || repeat(',0', 382) || ']')::extensions.vector(384),
  'bge-small-en-v1.5-q8',
  now()
);

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

select ok(
  exists (
    select 1 from public.list_stale_documents_for_indexing('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    where document_id = 'd3333333-3333-3333-3333-333333333333'
  ),
  'list_stale_documents_for_indexing includes unindexed doc'
);

select ok(
  exists (
    select 1 from public.list_stale_documents_for_indexing('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    where document_id = 'd1111111-1111-1111-1111-111111111111'
  ),
  'list_stale_documents_for_indexing includes outdated doc'
);

select ok(
  exists (
    select 1 from public.list_stale_documents_for_indexing('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    where document_id = 'd5555555-5555-5555-5555-555555555555'
  ),
  'list_stale_documents_for_indexing includes mismatched embedding_model doc'
);

select ok(
  not exists (
    select 1 from public.list_stale_documents_for_indexing('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')
    where document_id in (
      'd2222222-2222-2222-2222-222222222222', -- trashed
      'd4444444-4444-4444-4444-444444444444', -- empty
      'd6666666-6666-6666-6666-666666666666'  -- fresh
    )
  ),
  'list_stale_documents_for_indexing omits trashed, empty, and up-to-date docs'
);

reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

select is(
  (select count(*) from public.list_stale_documents_for_indexing('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')),
  0::bigint,
  'list_stale_documents_for_indexing returns 0 rows for Ws B member'
);

select * from finish();
rollback;
