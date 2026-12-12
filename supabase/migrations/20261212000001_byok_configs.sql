-- M3 Backend Topic 2: Server-only BYOK config table + legacy profile cleanup.
--
-- §1 — Drop unused plaintext BYOK columns from public.profiles. Repo checks
-- confirmed they are empty and unreferenced; removing them ensures plaintext
-- keys can never be written to a client-readable table.
alter table public.profiles
  drop column if exists byok_keys,
  drop column if exists chat_provider;

-- §2 — Server-only encrypted BYOK config store. Accessed exclusively via
-- service_role inside the `ai-proxy` Edge Function after JWT verification.
create table public.user_ai_configs (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users(id) on delete cascade,
  provider          text not null check (provider in ('deepseek', 'openai', 'openrouter', 'gemini', 'anthropic', 'custom')),
  label             text check (label is null or length(btrim(label)) <= 60),
  base_url          text,
  default_model     text not null check (length(btrim(default_model)) between 1 and 120),
  encrypted_api_key text not null check (length(encrypted_api_key) > 0),
  key_hint          text not null check (length(key_hint) > 0),
  is_active         boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),

  unique (user_id, provider),
  constraint user_ai_configs_base_url_consistent check (
    (provider = 'custom' and base_url is not null and length(btrim(base_url)) > 0)
    or
    (provider <> 'custom' and base_url is null)
  )
);

-- Enforce at most one active provider config per user.
create unique index user_ai_configs_one_active_per_user
  on public.user_ai_configs (user_id)
  where is_active = true;

-- Keep updated_at current on every row update.
create or replace function public.user_ai_configs_touch()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger user_ai_configs_touch
  before update on public.user_ai_configs
  for each row execute function public.user_ai_configs_touch();

-- §3 — Strict lockdown: enable + force RLS with zero client privileges.
alter table public.user_ai_configs enable row level security;
alter table public.user_ai_configs force row level security;

revoke all on public.user_ai_configs from anon, authenticated;
grant all on public.user_ai_configs to service_role;
