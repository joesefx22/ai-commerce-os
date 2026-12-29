-- AI Commerce OS — Social Media Automation & Insights Schema (Multi-Tenant)
-- Run once in Supabase SQL Editor

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  client_id text not null default 'ace-gear',
  post_type text not null check (post_type in ('reel', 'image', 'carousel', 'story')),
  platforms text[] not null default array['facebook', 'instagram'],
  content_pillar text not null default 'product_spotlight'
    check (content_pillar in ('educational', 'product_spotlight', 'offer_comparison', 'social_proof', 'behind_the_scenes')),
  title text,
  caption text not null,
  hashtags text[] not null default '{}',
  media_items jsonb not null default '[]'::jsonb,
  product_sku text,
  utm_url text,
  status text not null default 'pending_approval'
    check (status in ('draft', 'pending_approval', 'approved', 'scheduled', 'publishing', 'published', 'failed', 'cancelled')),
  scheduled_at timestamptz,
  published_at timestamptz,
  meta_fb_post_id text,
  meta_ig_media_id text,
  cloudinary_cleaned boolean not null default false,
  telegram_chat_id text,
  telegram_message_id bigint,
  telegram_archive_id bigint,
  error_log text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_social_posts_due
  on public.social_posts (status, scheduled_at)
  where status in ('scheduled', 'approved');

create index if not exists idx_social_posts_client
  on public.social_posts (client_id, created_at desc);

create table if not exists public.social_comments (
  id uuid primary key default gen_random_uuid(),
  client_id text not null default 'ace-gear',
  platform text not null check (platform in ('facebook', 'instagram')),
  meta_comment_id text unique not null,
  meta_post_id text,
  author_id text,
  author_name text,
  comment_text text not null,
  intent text not null default 'other'
    check (intent in ('price_inquiry', 'product_question', 'objection', 'complaint', 'praise', 'spam', 'other')),
  extracted_topic text,
  public_reply text,
  dm_sent boolean not null default false,
  is_hidden boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'replied', 'escalated', 'hidden', 'ignored')),
  created_at timestamptz not null default now()
);

create index if not exists idx_social_comments_client_intent
  on public.social_comments (client_id, intent, created_at desc);

create table if not exists public.social_insights (
  id uuid primary key default gen_random_uuid(),
  client_id text not null default 'ace-gear',
  post_id uuid references public.social_posts(id) on delete cascade,
  platform text not null check (platform in ('facebook', 'instagram')),
  impressions integer not null default 0,
  reach integer not null default 0,
  likes integer not null default 0,
  comments_count integer not null default 0,
  shares integer not null default 0,
  saves integer not null default 0,
  hook_rate_3s numeric(5,2),
  ad_spend_egp numeric(10,2) not null default 0,
  attributed_orders integer not null default 0,
  captured_at timestamptz not null default now()
);

create index if not exists idx_social_insights_post
  on public.social_insights (post_id, captured_at desc);

-- ─────────────────────────────────────────────────────────────
-- Security: RLS + service_role-only access (AGENTS.md §3.1)
-- Idempotent: safe to re-run. See also 003_social_rls_and_locks.sql.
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
