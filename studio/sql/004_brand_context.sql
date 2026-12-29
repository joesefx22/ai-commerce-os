-- AI Commerce OS — 004: Multi-Tenant Admin Active Brand Preferences
-- Run once in Supabase SQL Editor (idempotent — safe to re-run).

create table if not exists public.ops_admin_preferences (
  chat_id text primary key,
  active_client_id text not null default 'ace-gear',
  updated_at timestamptz not null default now()
);

alter table public.ops_admin_preferences enable row level security;

revoke all on table public.ops_admin_preferences from public, anon, authenticated;
grant all on table public.ops_admin_preferences to service_role;

drop policy if exists ops_admin_preferences_service_role_all on public.ops_admin_preferences;
create policy ops_admin_preferences_service_role_all on public.ops_admin_preferences
  for all to service_role using (true) with check (true);

notify pgrst, 'reload schema';
