-- AI Commerce OS — 003: Social RLS hardening, publish locks & Meta webhook dedupe
-- Run once in Supabase SQL Editor (idempotent — safe to re-run).
-- Requires 001_social_automation.sql and 002_ops_monitoring_rpc.sql to have been run first.

-- ─────────────────────────────────────────────────────────────
-- 1) RLS + service_role-only access on social tables
-- ─────────────────────────────────────────────────────────────
alter table public.social_posts enable row level security;
alter table public.social_comments enable row level security;
alter table public.social_insights enable row level security;

revoke all on table public.social_posts from public, anon, authenticated;
revoke all on table public.social_comments from public, anon, authenticated;
revoke all on table public.social_insights from public, anon, authenticated;

grant all on table public.social_posts to service_role;
grant all on table public.social_comments to service_role;
grant all on table public.social_insights to service_role;

drop policy if exists social_posts_service_role_all on public.social_posts;
create policy social_posts_service_role_all on public.social_posts
  for all to service_role using (true) with check (true);

drop policy if exists social_comments_service_role_all on public.social_comments;
create policy social_comments_service_role_all on public.social_comments
  for all to service_role using (true) with check (true);

drop policy if exists social_insights_service_role_all on public.social_insights;
create policy social_insights_service_role_all on public.social_insights
  for all to service_role using (true) with check (true);

-- ─────────────────────────────────────────────────────────────
-- 2) Publish lock support (status = 'publishing' is already allowed by the 001 check constraint)
--    The app claims a post atomically with:
--      update social_posts set status = 'publishing' where id = $1 and status in (...) returning *;
--    This index makes stale-lock inspection (/social_queue) cheap.
-- ─────────────────────────────────────────────────────────────
create index if not exists idx_social_posts_publishing
  on public.social_posts (status, updated_at)
  where status = 'publishing';

-- ─────────────────────────────────────────────────────────────
-- 3) Meta webhook idempotency (DM message IDs `mid` / WhatsApp message ids)
--    The webhook inserts the event id first; a duplicate delivery hits the PK and is skipped.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.meta_webhook_events (
  event_id text primary key,
  kind text not null default 'message',
  channel text,
  sender_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_meta_webhook_events_created
  on public.meta_webhook_events (created_at);

alter table public.meta_webhook_events enable row level security;
revoke all on table public.meta_webhook_events from public, anon, authenticated;
grant all on table public.meta_webhook_events to service_role;

drop policy if exists meta_webhook_events_service_role_all on public.meta_webhook_events;
create policy meta_webhook_events_service_role_all on public.meta_webhook_events
  for all to service_role using (true) with check (true);

-- ─────────────────────────────────────────────────────────────
-- 4) Harden 002 security definer RPC (AGENTS.md §3.2)
-- ─────────────────────────────────────────────────────────────
alter function public.get_db_health_stats() set search_path = public;
revoke all on function public.get_db_health_stats() from public, anon, authenticated;
grant execute on function public.get_db_health_stats() to service_role;
