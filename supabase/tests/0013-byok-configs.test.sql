-- M3 Backend Topic 2: BYOK user_ai_configs + legacy profile column cleanup.
-- Assertion order:
--   1-2  profiles.byok_keys and profiles.chat_provider are removed
--   3    signup trigger (handle_new_user) still creates profiles row cleanly
--   4-7  anon receives 42501 on SELECT/INSERT/UPDATE/DELETE of user_ai_configs
--   8-11 authenticated receives 42501 on SELECT/INSERT/UPDATE/DELETE of user_ai_configs
--   12   service_role can INSERT and SELECT user_ai_configs
--   13-16 CHECK constraints: bogus provider, custom missing base_url, non-custom with base_url, empty key_hint
--   17-18 unique(user_id, provider) and partial unique index (at most one active per user)

begin;
\ir helpers.pgsql
select plan(18);

insert into auth.users (id, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data)
values (
  '11111111-1111-1111-1111-111111111111',
  'byok-user-1@test.dev',
  crypt('Str0ng!Pass', gen_salt('bf')),
  now(),
  '{"provider":"email","providers":["email"]}',
  '{"name":"BYOK Tester"}'
);

-- ── 1-3: Legacy profiles cleanup & signup trigger parity ─────────────────────

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'byok_keys'
  ),
  'profiles.byok_keys column is dropped'
);

select ok(
  not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'chat_provider'
  ),
  'profiles.chat_provider column is dropped'
);

select is(
  (select name from public.profiles where id = '11111111-1111-1111-1111-111111111111'),
  'BYOK Tester',
  'handle_new_user trigger still populates profiles after column cleanup'
);

-- Seed one row as superuser/service_role for privilege & constraint checks
insert into public.user_ai_configs (
  user_id, provider, label, base_url, default_model, encrypted_api_key, key_hint, is_active
) values (
  '11111111-1111-1111-1111-111111111111',
  'deepseek',
  'My DeepSeek',
  null,
  'deepseek-flash',
  'v1:ZmFrZWNpcGhlcnRleHQ=',
  '••••a1b2',
  true
);

-- ── 4-7: anon completely locked out (42501) ──────────────────────────────────

select tests.sign_out();
set local role anon;

select throws_ok(
  $$select * from public.user_ai_configs$$,
  '42501', null, 'anon cannot SELECT user_ai_configs'
);
select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'openai', 'gpt-4o-mini', 'v1:abc', '••••1234')$$,
  '42501', null, 'anon cannot INSERT user_ai_configs'
);
select throws_ok(
  $$update public.user_ai_configs set is_active = false$$,
  '42501', null, 'anon cannot UPDATE user_ai_configs'
);
select throws_ok(
  $$delete from public.user_ai_configs$$,
  '42501', null, 'anon cannot DELETE user_ai_configs'
);

reset role;

-- ── 8-11: authenticated completely locked out (42501) ────────────────────────

select tests.authenticate_as('11111111-1111-1111-1111-111111111111');
set local role authenticated;

select throws_ok(
  $$select * from public.user_ai_configs$$,
  '42501', null, 'authenticated cannot SELECT user_ai_configs'
);
select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'openai', 'gpt-4o-mini', 'v1:abc', '••••1234')$$,
  '42501', null, 'authenticated cannot INSERT user_ai_configs'
);
select throws_ok(
  $$update public.user_ai_configs set is_active = false$$,
  '42501', null, 'authenticated cannot UPDATE user_ai_configs'
);
select throws_ok(
  $$delete from public.user_ai_configs$$,
  '42501', null, 'authenticated cannot DELETE user_ai_configs'
);

reset role;

-- ── 12: service_role can read & write ────────────────────────────────────────

set local role service_role;
select is(
  (select count(*) from public.user_ai_configs where user_id = '11111111-1111-1111-1111-111111111111'),
  1::bigint,
  'service_role can read user_ai_configs'
);
reset role;

-- ── 13-16: CHECK constraints ─────────────────────────────────────────────────

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'unknown_llm', 'm1', 'v1:abc', '••••1234')$$,
  '23514', null, 'rejects unknown provider'
);

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, base_url, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'custom', null, 'local-model', 'v1:abc', '••••1234')$$,
  '23514', null, 'rejects custom provider without base_url'
);

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, base_url, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'openai', 'https://evil.example', 'gpt-4o-mini', 'v1:abc', '••••1234')$$,
  '23514', null, 'rejects non-custom provider with non-null base_url'
);

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint)
    values ('11111111-1111-1111-1111-111111111111', 'openai', 'gpt-4o-mini', 'v1:abc', '')$$,
  '23514', null, 'rejects empty key_hint'
);

-- ── 17-18: Uniqueness & single active config invariant ───────────────────────

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint, is_active)
    values ('11111111-1111-1111-1111-111111111111', 'deepseek', 'deepseek-v4-pro', 'v1:xyz', '••••9999', false)$$,
  '23505', null, 'rejects duplicate (user_id, provider)'
);

select throws_ok(
  $$insert into public.user_ai_configs (user_id, provider, default_model, encrypted_api_key, key_hint, is_active)
    values ('11111111-1111-1111-1111-111111111111', 'openai', 'gpt-4o-mini', 'v1:xyz', '••••9999', true)$$,
  '23505', null, 'partial unique index prevents two active configs for same user'
);

select * from finish();
rollback;
