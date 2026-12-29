-- Run once in Supabase SQL Editor to enable exact DB size monitoring in /status
create or replace function public.get_db_health_stats()
returns jsonb
language sql
security definer
set search_path = public
as $$
  select jsonb_build_object(
    'db_size_bytes', pg_database_size(current_database()),
    'db_size_mb', round((pg_database_size(current_database())::numeric / (1024 * 1024)), 2),
    'free_limit_mb', 500,
    'social_posts_count', coalesce((select count(*) from public.social_posts), 0),
    'social_comments_count', coalesce((select count(*) from public.social_comments), 0),
    'checked_at', now()
  );
$$;

revoke all on function public.get_db_health_stats() from public, anon, authenticated;
grant execute on function public.get_db_health_stats() to service_role;