-- Editor M2 spec (2026-12-09) — backend delta. Assertion order:
--   1-2  documents is in the supabase_realtime publication (and publishes
--        UPDATE, which the lock/deleted banners consume)
--   3-4  is_workspace_owner: owner true, member false
--   5-8  purge policy: owner DELETE removes the row; member / non-member /
--        soft-deleted-workspace owner DELETE matches 0 rows silently (RLS
--        USING acts as a filter — same convention as 0010 tests 24/26)
--   9    member soft-delete UPDATE (deleted_at) still allowed — delete
--        semantics are soft, the member path never touches DELETE

begin;
\ir helpers.pgsql
select plan(9);

insert into auth.users (id, email, encrypted_password) values
  ('11111111-1111-1111-1111-111111111111', 'owner-a@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('22222222-2222-2222-2222-222222222222', 'member-b@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('33333333-3333-3333-3333-333333333333', 'stranger-c@test.dev', crypt('Str0ng!Pass', gen_salt('bf')));

insert into public.workspaces (id, name, owner_id)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ws A', '11111111-1111-1111-1111-111111111111');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'member');

insert into public.documents (id, workspace_id, title, type, source)
values ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'Doc A', 'spec', 'native');

-- Soft-deleted workspace stranded doc: even its Owner may not purge —
-- is_workspace_owner requires a live workspace.
insert into public.workspaces (id, name, owner_id)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Ws C', '33333333-3333-3333-3333-333333333333');
insert into public.workspace_members (workspace_id, user_id, role)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '33333333-3333-3333-3333-333333333333', 'owner');
insert into public.documents (workspace_id, title, type, source)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Buried doc', 'spec', 'native');
update public.workspaces set deleted_at = now()
where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

-- ── 1-2: Realtime publication ───────────────────────────────────────

select ok(
  exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'documents'
  ),
  'documents is in supabase_realtime publication'
);
select ok(
  exists (
    select 1 from pg_publication pub
    where pub.pubname = 'supabase_realtime'
      and pub.pubupdate
  ),
  'supabase_realtime publishes UPDATE (lock/deleted banners need it)'
);

-- ── 3-4: is_workspace_owner helper ──────────────────────────────────

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;
select is(
  public.is_workspace_owner('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  true,
  'owner recognized by is_workspace_owner'
);
reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;
select is(
  public.is_workspace_owner('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'),
  false,
  'member not recognized by is_workspace_owner'
);
reset role;

-- ── 5-8: purge = owner-only DELETE ──────────────────────────────────

-- 5: owner purges the row outright.
select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;
delete from public.documents
where id = 'c0000000-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.documents
    where id = 'c0000000-0000-0000-0000-000000000001'),
  0::bigint,
  'owner DELETE purges the row'
);
reset role;

-- 6: member DELETE matches 0 rows — the row survives (state checked in
-- the same member context, which can see the row).
insert into public.documents (id, workspace_id, title, type, source)
values ('c0000000-0000-0000-0000-000000000001', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
        'Doc A', 'spec', 'native');
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;
delete from public.documents
where id = 'c0000000-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.documents
    where id = 'c0000000-0000-0000-0000-000000000001'),
  1::bigint,
  'member DELETE (purge) silently ignored'
);
reset role;

-- 7: non-member DELETE matches 0 rows (row checked as member B — C sees
-- nothing, same reasoning as 0010 assertion 26).
select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;
delete from public.documents
where id = 'c0000000-0000-0000-0000-000000000001';
reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;
select is(
  (select count(*) from public.documents
    where id = 'c0000000-0000-0000-0000-000000000001'),
  1::bigint,
  'non-member DELETE (purge) silently ignored'
);
reset role;

-- 8: even the Owner of a soft-deleted workspace may not purge its docs —
-- the row survives (checked as superuser: C's RLS view hides it entirely).
select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;
delete from public.documents
where workspace_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';
reset role;
select is(
  (select count(*) from public.documents
    where workspace_id = 'cccccccc-cccc-cccc-cccc-cccccccccccc'),
  1::bigint,
  'purge denied in soft-deleted workspace'
);

-- 9: member soft-delete UPDATE of deleted_at still allowed — the trash
-- flow never uses DELETE for non-owners.
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;
update public.documents set deleted_at = now()
where id = 'c0000000-0000-0000-0000-000000000001';
select is(
  (select count(*) from public.documents
    where id = 'c0000000-0000-0000-0000-000000000001'
      and deleted_at is not null),
  1::bigint,
  'member soft-delete UPDATE allowed'
);
reset role;

select * from finish();
rollback;
