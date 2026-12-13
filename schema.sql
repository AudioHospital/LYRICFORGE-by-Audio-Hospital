-- LYRICFORGE database. Run once in Supabase > SQL Editor.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text, tier text not null default 'free',
  daily_limit_override int, is_admin boolean not null default false,
  created_at timestamptz not null default now());

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  folder text not null default '' check (char_length(folder) <= 60),
  genre text not null default '', mood text not null default '',
  language text not null default 'English', structure text not null default '',
  concept text not null default '' check (char_length(concept) <= 2000),
  lyrics text not null default '' check (char_length(lyrics) <= 20000),
  created_at timestamptz not null default now(), updated_at timestamptz not null default now());

create table if not exists public.generations (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references public.projects(id) on delete set null,
  generation_type text not null, prompt_metadata jsonb not null default '{}',
  status text not null default 'pending', error text,
  input_tokens int not null default 0, output_tokens int not null default 0,
  created_at timestamptz not null default now());
create index if not exists generations_user_time on public.generations(user_id, created_at desc);

create table if not exists public.app_settings (
  id int primary key default 1 check (id = 1),
  model text not null default 'gemini-3.8-flash',
  daily_limit int not null default 10, pro_daily_limit int not null default 100,
  per_minute int not null default 4, global_daily_cap int not null default 200,
  max_output_tokens int not null default 8192, paused boolean not null default false);
insert into public.app_settings(id) values (1) on conflict do nothing;

create or replace function public.new_profile() returns trigger language plpgsql security definer set search_path = public as $$
begin insert into profiles(id,email) values (new.id,new.email) on conflict do nothing; return new; end $$;
drop trigger if exists on_signup on auth.users;
create trigger on_signup after insert on auth.users for each row execute function public.new_profile();

create or replace function public.touch() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists projects_touch on public.projects;
create trigger projects_touch before update on public.projects for each row execute function public.touch();

-- Row level security: a user can only ever reach their own rows.
alter table public.profiles enable row level security;
alter table public.projects enable row level security;
alter table public.generations enable row level security;
alter table public.app_settings enable row level security;
drop policy if exists own_profile on public.profiles;
create policy own_profile on public.profiles for select using (id = auth.uid());
drop policy if exists own_projects on public.projects;
create policy own_projects on public.projects for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_generations on public.generations;
create policy own_generations on public.generations for select using (user_id = auth.uid());
revoke insert, update, delete on public.profiles, public.generations from anon, authenticated;
revoke all on public.app_settings from anon, authenticated;

-- Atomic quota check + reservation. Only the server (service role) may call it.
create or replace function public.begin_generation(p_user uuid, p_type text, p_meta jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s app_settings; p profiles; lim int; used int; recent int; total int; gid bigint;
  day_start timestamptz := date_trunc('day', now() at time zone 'utc') at time zone 'utc';
begin
  perform pg_advisory_xact_lock(727274);
  select * into s from app_settings where id = 1;
  select * into p from profiles where id = p_user;
  if p.id is null then insert into profiles(id) values (p_user) returning * into p; end if;
  if s.paused then return jsonb_build_object('ok',false,'reason','paused'); end if;
  lim := coalesce(p.daily_limit_override, case when p.tier = 'pro' then s.pro_daily_limit else s.daily_limit end);
  select count(*) into recent from generations where user_id = p_user and created_at > now() - interval '1 minute';
  if recent >= s.per_minute then return jsonb_build_object('ok',false,'reason','throttle'); end if;
  select count(*) into used from generations where user_id = p_user and created_at >= day_start and status <> 'failed';
  if used >= lim then return jsonb_build_object('ok',false,'reason','daily','limit',lim); end if;
  select count(*) into total from generations where created_at >= day_start;
  if total >= s.global_daily_cap then return jsonb_build_object('ok',false,'reason','global'); end if;
  insert into generations(user_id,generation_type,prompt_metadata) values (p_user,p_type,p_meta) returning id into gid;
  return jsonb_build_object('ok',true,'id',gid,'model',s.model,'max_output_tokens',s.max_output_tokens,'remaining',lim-used-1,'limit',lim);
end $$;

create or replace function public.finish_generation(p_id bigint, p_status text, p_error text, p_in int, p_out int)
returns void language sql security definer set search_path = public as $$
  update generations set status = p_status, error = left(p_error,300), input_tokens = p_in, output_tokens = p_out where id = p_id $$;

create or replace function public.usage_today(p_user uuid) returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object('limit', coalesce(p.daily_limit_override, case when p.tier='pro' then s.pro_daily_limit else s.daily_limit end),
    'used', (select count(*) from generations g where g.user_id = p_user and g.status <> 'failed'
             and g.created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'),
    'is_admin', p.is_admin, 'tier', p.tier)
  from profiles p, app_settings s where p.id = p_user and s.id = 1 $$;

create or replace function public.admin_overview() returns jsonb language sql security definer set search_path = public as $$
  select jsonb_build_object(
    'users', (select count(*) from profiles),
    'days', coalesce((select jsonb_agg(d order by d.day desc) from (
        select (created_at at time zone 'utc')::date as day, count(*) as total,
          count(*) filter (where status='failed') as failed,
          sum(input_tokens) as input_tokens, sum(output_tokens) as output_tokens
        from generations where created_at > now() - interval '14 days' group by 1) d), '[]'),
    'errors', coalesce((select jsonb_agg(e order by e.created_at desc) from (
        select created_at, generation_type, error from generations where status='failed' order by created_at desc limit 40) e), '[]'),
    'settings', (select to_jsonb(s) - 'id' from app_settings s where id=1)) $$;

create or replace function public.admin_save_settings(p jsonb) returns void language sql security definer set search_path = public as $$
  update app_settings set
    model = coalesce(p->>'model', model),
    daily_limit = coalesce((p->>'daily_limit')::int, daily_limit),
    pro_daily_limit = coalesce((p->>'pro_daily_limit')::int, pro_daily_limit),
    per_minute = coalesce((p->>'per_minute')::int, per_minute),
    global_daily_cap = coalesce((p->>'global_daily_cap')::int, global_daily_cap),
    max_output_tokens = coalesce((p->>'max_output_tokens')::int, max_output_tokens),
    paused = coalesce((p->>'paused')::boolean, paused) where id = 1 $$;

revoke execute on function public.begin_generation(uuid,text,jsonb), public.finish_generation(bigint,text,text,int,int),
  public.usage_today(uuid), public.admin_overview(), public.admin_save_settings(jsonb) from public, anon, authenticated;
grant execute on function public.begin_generation(uuid,text,jsonb), public.finish_generation(bigint,text,text,int,int),
  public.usage_today(uuid), public.admin_overview(), public.admin_save_settings(jsonb) to service_role;

-- After you register in the app, make yourself admin:
-- update public.profiles set is_admin = true where email = 'you@example.com';

-- New Supabase projects do not expose tables automatically.
grant select, insert, update, delete on public.projects to authenticated;
grant select on public.profiles, public.generations to authenticated;
