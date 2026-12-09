create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,
  kind text not null,
  paper_id text,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists records_user_kind on public.records (user_id, kind);
create index if not exists records_user_paper on public.records (user_id, paper_id);

alter table public.records enable row level security;

drop policy if exists "records: lecture de ses données" on public.records;
drop policy if exists "records: ajout de ses données" on public.records;
drop policy if exists "records: modification de ses données" on public.records;
drop policy if exists "records: suppression de ses données" on public.records;

create policy "records: lecture de ses données" on public.records
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "records: ajout de ses données" on public.records
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "records: modification de ses données" on public.records
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "records: suppression de ses données" on public.records
  for delete to authenticated using ((select auth.uid()) = user_id);

insert into storage.buckets (id, name, public, file_size_limit)
values ('papers', 'papers', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit;

drop policy if exists "papers: lecture de ses fichiers" on storage.objects;
drop policy if exists "papers: ajout de ses fichiers" on storage.objects;
drop policy if exists "papers: modification de ses fichiers" on storage.objects;
drop policy if exists "papers: suppression de ses fichiers" on storage.objects;

create policy "papers: lecture de ses fichiers" on storage.objects
  for select to authenticated using (bucket_id = 'papers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "papers: ajout de ses fichiers" on storage.objects
  for insert to authenticated with check (bucket_id = 'papers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "papers: modification de ses fichiers" on storage.objects
  for update to authenticated using (bucket_id = 'papers' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "papers: suppression de ses fichiers" on storage.objects
  for delete to authenticated using (bucket_id = 'papers' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table if not exists public.ai_usage (
  user_id uuid not null references auth.users (id) on delete cascade,
  day date not null default current_date,
  requests integer not null default 0,
  primary key (user_id, day)
);

alter table public.ai_usage enable row level security;

drop policy if exists "ai_usage: lecture de sa consommation" on public.ai_usage;
create policy "ai_usage: lecture de sa consommation" on public.ai_usage
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.count_ai_request()
returns integer
language sql
security definer
set search_path = ''
as $$
  insert into public.ai_usage (user_id, day, requests)
  values (auth.uid(), current_date, 1)
  on conflict (user_id, day) do update set requests = public.ai_usage.requests + 1
  returning requests;
$$;

revoke all on function public.count_ai_request() from public, anon;
grant execute on function public.count_ai_request() to authenticated;

