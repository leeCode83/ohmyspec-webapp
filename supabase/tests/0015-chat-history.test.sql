-- M3 Backend Topic 4: Private per-user chat_threads and chat_messages.
-- Assertion order:
--   1-2   User 1 (member of Ws A) can CRUD own chat_threads and chat_messages
--   3-7   Same-workspace Owner (User 2 in Ws A) sees 0 threads & 0 messages
--         of User 1 and cannot INSERT/UPDATE/DELETE them
--   8-9   Cross-workspace / soft-deleted workspace members cannot read/write
--   10-12 Column grants: chat_threads UPDATE allows title, blocks user_id /
--         workspace_id / document_id reassignment (42501)
--   13    Integrity trigger rejects thread whose document_id != workspace_id
--   14    AFTER INSERT trigger on chat_messages bumps parent thread updated_at
--   15-16 chat_messages UPDATE allows parts/content, blocks role mutation (42501)
--   17    Deleting a chat_thread cascades to its chat_messages

begin;
\ir helpers.pgsql
select plan(17);

insert into auth.users (id, email, encrypted_password) values
  ('11111111-1111-1111-1111-111111111111', 'chat-member@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('22222222-2222-2222-2222-222222222222', 'chat-owner@test.dev', crypt('Str0ng!Pass', gen_salt('bf'))),
  ('33333333-3333-3333-3333-333333333333', 'chat-stranger@test.dev', crypt('Str0ng!Pass', gen_salt('bf')));

insert into public.workspaces (id, name, owner_id) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Ws A', '22222222-2222-2222-2222-222222222222'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Ws B', '33333333-3333-3333-3333-333333333333');

insert into public.workspace_members (workspace_id, user_id, role) values
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '22222222-2222-2222-2222-222222222222', 'owner'),
  ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', '11111111-1111-1111-1111-111111111111', 'member'),
  ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', '33333333-3333-3333-3333-333333333333', 'owner');

insert into public.documents (id, workspace_id, title, type, source) values
  ('d1111111-1111-1111-1111-111111111111', 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Spec A', 'spec', 'native'),
  ('d2222222-2222-2222-2222-222222222222', 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Spec B', 'spec', 'native');

-- ── 1-2: User 1 creates thread + message in Ws A ─────────────────────────────

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

insert into public.chat_threads (id, workspace_id, document_id, title)
values (
  'e1111111-1111-1111-1111-111111111111',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'd1111111-1111-1111-1111-111111111111',
  'Auth review thread'
);

insert into public.chat_messages (id, thread_id, role, content, parts)
values (
  'f1111111-1111-1111-1111-111111111111',
  'e1111111-1111-1111-1111-111111111111',
  'user',
  'Summarize the auth model',
  '[{"type":"text","text":"Summarize the auth model"}]'::jsonb
);

select is(
  (select count(*) from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111'),
  1::bigint,
  'User 1 can create and read their own chat_thread'
);

select is(
  (select count(*) from public.chat_messages where thread_id = 'e1111111-1111-1111-1111-111111111111'),
  1::bigint,
  'User 1 can create and read their own chat_messages'
);

-- ── 3-7: Same-workspace Owner (User 2) is completely isolated ────────────────

reset role;
select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

select is(
  (select count(*) from public.chat_threads),
  0::bigint,
  'workspace Owner sees 0 threads owned by another member in same workspace'
);

select is(
  (select count(*) from public.chat_messages),
  0::bigint,
  'workspace Owner sees 0 messages owned by another member in same workspace'
);

select throws_ok(
  $$insert into public.chat_messages (thread_id, role, content)
    values ('e1111111-1111-1111-1111-111111111111', 'user', 'Snooping')$$,
  '42501', null, 'workspace Owner cannot insert message into User 1 thread'
);

update public.chat_threads set title = 'Hijacked'
where id = 'e1111111-1111-1111-1111-111111111111';

reset role;
select is(
  (select title from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111'),
  'Auth review thread',
  'workspace Owner cannot update User 1 thread'
);

select tests.authenticate_as('22222222-2222-2222-2222-222222222222');
set local role authenticated;

delete from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111';

reset role;
select is(
  (select count(*) from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111'),
  1::bigint,
  'workspace Owner cannot delete User 1 thread'
);

-- ── 8-9: Cross-workspace & soft-deleted workspace isolation ──────────────────

select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;

select throws_ok(
  $$insert into public.chat_threads (workspace_id, document_id, title)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd1111111-1111-1111-1111-111111111111', 'Cross Ws')$$,
  '42501', null, 'stranger cannot create thread in Ws A'
);

reset role;
update public.workspaces set deleted_at = now()
where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

select tests.authenticate_as('33333333-3333-3333-3333-333333333333');
set local role authenticated;

select throws_ok(
  $$insert into public.chat_threads (workspace_id, document_id, title)
    values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'd2222222-2222-2222-2222-222222222222', 'Deleted Ws')$$,
  '42501', null, 'member of soft-deleted workspace cannot create thread'
);

-- ── 10-12: Column grant lockdown on chat_threads ─────────────────────────────

reset role;
select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

update public.chat_threads set title = 'Updated title'
where id = 'e1111111-1111-1111-1111-111111111111';

select is(
  (select title from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111'),
  'Updated title',
  'User 1 can update own thread title'
);

select throws_ok(
  $$update public.chat_threads set user_id = '22222222-2222-2222-2222-222222222222'
    where id = 'e1111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'chat_threads.user_id is not updatable'
);

select throws_ok(
  $$update public.chat_threads set workspace_id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'
    where id = 'e1111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'chat_threads.workspace_id is not updatable'
);

-- ── 13: Integrity trigger rejects mismatched document_id / workspace_id ──────

select throws_ok(
  $$insert into public.chat_threads (workspace_id, document_id, title)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'd2222222-2222-2222-2222-222222222222', 'Mismatch')$$,
  '23514', null, 'integrity trigger rejects thread with document_id from another workspace'
);

-- ── 14: AFTER INSERT on chat_messages bumps thread.updated_at ────────────────

reset role;
update public.chat_threads
set updated_at = now() - interval '10 minutes'
where id = 'e1111111-1111-1111-1111-111111111111';

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

insert into public.chat_messages (thread_id, role, content, parts)
values (
  'e1111111-1111-1111-1111-111111111111',
  'assistant',
  'Here is the summary.',
  '[{"type":"text","text":"Here is the summary."}]'::jsonb
);

select ok(
  (select updated_at > now() - interval '1 minute'
   from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111'),
  'inserting a chat_message bumps parent chat_threads.updated_at'
);

-- ── 15-16: chat_messages column grant lockdown ───────────────────────────────

update public.chat_messages
set parts = '[{"type":"tool-proposal","status":"applied"}]'::jsonb
where id = 'f1111111-1111-1111-1111-111111111111';

select is(
  (select parts->0->>'status' from public.chat_messages where id = 'f1111111-1111-1111-1111-111111111111'),
  'applied',
  'User 1 can update chat_messages.parts'
);

select throws_ok(
  $$update public.chat_messages set role = 'assistant'
    where id = 'f1111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'chat_messages.role is not updatable'
);

-- ── 17: Cascade delete ───────────────────────────────────────────────────────

delete from public.chat_threads where id = 'e1111111-1111-1111-1111-111111111111';

reset role;
select is(
  (select count(*) from public.chat_messages where thread_id = 'e1111111-1111-1111-1111-111111111111'),
  0::bigint,
  'deleting a chat_thread cascades and deletes all its messages'
);

select * from finish();
rollback;
