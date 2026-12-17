-- Run this in your Supabase Dashboard -> SQL Editor

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id text not null,
  status text not null default 'New',
  clicked_at timestamptz,
  updated_at timestamptz not null default now(),
  notes text not null default '',
  job_snapshot jsonb,
  unique (user_id, job_id)
);

create table if not exists public.watchlist_checks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  company_name text not null,
  last_checked_at timestamptz not null default now(),
  unique (user_id, company_name)
);

grant usage on schema public to anon, authenticated;
grant all on public.applications to authenticated;
grant all on public.watchlist_checks to authenticated;

alter table public.applications enable row level security;
alter table public.watchlist_checks enable row level security;

drop policy if exists "Users manage own applications" on public.applications;
create policy "Users manage own applications"
  on public.applications
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users manage own watchlist checks" on public.watchlist_checks;
create policy "Users manage own watchlist checks"
  on public.watchlist_checks
  for all
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
