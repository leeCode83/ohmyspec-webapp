-- Document import spec (2026-11-28) — schema delta: widened file_type
-- CHECK (+xlsx, +csv) and the 4 MB imported-content cap. Constraint
-- violations assert SQLSTATE 23514 only (same convention as 0010 — raw
-- check_violation messages are Postgres internals, not API). Assertion
-- order:
--   1    imported xlsx accepted
--   2    imported csv accepted
--   3    bogus file_type 'rtf' still rejected
--   4    imported content over 4 MB rejected (documents_imported_content_cap)
--   5    imported content at exactly 4 MB accepted (inclusive boundary)
--   6    native row over 4 MB accepted (cap exempts native autosave)
--   7    imported xlsx without storage_path rejected (shape regression)
--   8    cross-workspace insert denied (RLS, 42501)
--   9    storage.objects foreign-workspace path denied (42501)
--   10   storage.objects own-workspace path accepted
begin;
\ir helpers.pgsql
select plan(10);

insert into auth.users (id, email, encrypted_password) values
  ('11111111-1111-1111-1111-111111111111', 'owner-a@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('22222222-2222-2222-2222-222222222222', 'member-b@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('33333333-3333-3333-3333-333333333333', 'stranger-c@test.dev', crypt('Str0ng!Pass', gen_salt('bf')));

insert into public.workspaces (id, name, owner_id)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ws A', '11111111-1111-1111-1111-111111111111');
insert into public.workspace_members (workspace_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'member');

-- Ws C stays live: stranger C uses it only to prove the cross-workspace
-- and foreign-storage-path denials.
insert into public.workspaces (id, name, owner_id)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', 'Ws C', '33333333-3333-3333-3333-333333333333');
insert into public.workspace_members (workspace_id, user_id, role)
values ('cccccccc-cccc-cccc-cccc-cccccccccccc', '33333333-3333-3333-3333-333333333333', 'owner');

-- Cases 1-7 run as a Ws A member on granted columns only (naming a
-- server-generated column denies as 42501 and aborts the transaction),
-- so rows are identified by storage_path / title in the count checks.
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

-- 1: the widened file_type CHECK accepts the new xlsx import type.
insert into public.documents (workspace_id, title, type, source, file_type, storage_path)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Import xlsx', 'urs', 'imported', 'xlsx',
        'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-1/data.xlsx');
select is(
  (select count(*) from public.documents
    where storage_path = 'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-1/data.xlsx'),
  1::bigint,
  'imported xlsx row accepted'
);

-- 2: the widened file_type CHECK accepts the new csv import type.
insert into public.documents (workspace_id, title, type, source, file_type, storage_path)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Import csv', 'urs', 'imported', 'csv',
        'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-2/data.csv');
select is(
  (select count(*) from public.documents
    where storage_path = 'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-2/data.csv'),
  1::bigint,
  'imported csv row accepted'
);

-- 3: bogus file_type still rejected by the widened CHECK.
select throws_ok(
  $$insert into public.documents (workspace_id, title, type, source, file_type, storage_path)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Bogus type', 'urs', 'imported', 'rtf', 'ws/a.rtf')$$,
  '23514'
);

-- 4: imported extraction one byte over the 4 MB cap rejected
-- (documents_imported_content_cap).
select throws_ok(
  $$insert into public.documents (workspace_id, title, type, source, file_type, storage_path, content_md)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Too big', 'urs', 'imported', 'md', 'ws/big.md',
            repeat('x', 4194305))$$,
  '23514'
);

-- 5: exactly 4 MB passes — the cap is inclusive at the boundary.
insert into public.documents (workspace_id, title, type, source, file_type, storage_path, content_md)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Edge 4MB', 'urs', 'imported', 'md', 'ws/edge.md',
        repeat('x', 4194304));
select is(
  (select count(*) from public.documents where title = 'Edge 4MB'),
  1::bigint,
  'imported row at exactly 4 MB accepted'
);

-- 6: the cap exempts native rows — native autosave is a later milestone
-- and must not inherit the import cap.
insert into public.documents (workspace_id, title, type, source, content_md)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Native big', 'spec', 'native',
        repeat('x', 4194305));
select is(
  (select count(*) from public.documents where title = 'Native big'),
  1::bigint,
  'native row over 4 MB accepted (cap exemption)'
);

-- 7: imported shape regression — file_type without storage_path still
-- violates documents_source_consistent.
select throws_ok(
  $$insert into public.documents (workspace_id, title, type, source, file_type, storage_path)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Half shape', 'urs', 'imported', 'xlsx', null)$$,
  '23514'
);

-- 8: cross-workspace insert stays denied — RLS matter, not a constraint
-- one (stranger C is a member of live Ws C but not of Ws A).
reset role;
select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;
select throws_ok(
  $$insert into public.documents (workspace_id, title, type, source)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Sneaky import', 'urs', 'imported')$$,
  '42501'
);

-- 9-10: storage.objects policy parity on the imports bucket — the
-- foreign workspace path is denied, the own-workspace path accepted.
reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;
select throws_ok(
  $$insert into storage.objects (bucket_id, name)
    values ('imports', 'imports/cccccccc-cccc-cccc-cccc-cccccccccccc/doc/file.md')$$,
  '42501'
);
insert into storage.objects (bucket_id, name)
values ('imports', 'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-1/file.md');
select is(
  (select count(*) from storage.objects
    where name = 'imports/aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa/doc-1/file.md'),
  1::bigint,
  'member can insert own-workspace import path'
);

select * from finish();
rollback;
