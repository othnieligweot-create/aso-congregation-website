-- Run this entire file in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'viewer' check (role in ('admin','viewer')),
  created_at timestamptz not null default now()
);
create table if not exists public.brothers (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(trim(name)) > 0),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.schedules (
  id uuid primary key default gen_random_uuid(),
  week_start date not null unique,
  published boolean not null default false,
  created_at timestamptz not null default now()
);
create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.schedules(id) on delete cascade,
  meeting text not null check (meeting in ('Friday','Sunday')),
  section smallint null check (section in (1,2)),
  mic smallint not null check (mic in (1,2)),
  brother_id uuid not null references public.brothers(id),
  created_at timestamptz not null default now(),
  constraint assignment_slot_unique unique(schedule_id,meeting,section,mic),
  constraint assignment_section_rule check (
    (meeting='Friday' and section is null) or
    (meeting='Sunday' and section in (1,2))
  )
);

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists(select 1 from public.profiles where id = auth.uid() and role='admin');
$$;

alter table public.profiles enable row level security;
alter table public.brothers enable row level security;
alter table public.schedules enable row level security;
alter table public.assignments enable row level security;

drop policy if exists "profile self read" on public.profiles;
create policy "profile self read" on public.profiles for select to authenticated using (id=auth.uid());
drop policy if exists "admin manage profiles" on public.profiles;
create policy "admin manage profiles" on public.profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public read relevant brothers" on public.brothers;
create policy "public read relevant brothers" on public.brothers for select to anon,authenticated
using (active or exists (
  select 1 from public.assignments a join public.schedules s on s.id=a.schedule_id
  where a.brother_id=brothers.id and s.published=true
));
drop policy if exists "admin manage brothers" on public.brothers;
create policy "admin manage brothers" on public.brothers for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public read published schedules" on public.schedules;
create policy "public read published schedules" on public.schedules for select to anon,authenticated using (published or public.is_admin());
drop policy if exists "admin manage schedules" on public.schedules;
create policy "admin manage schedules" on public.schedules for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "public read published assignments" on public.assignments;
create policy "public read published assignments" on public.assignments for select to anon,authenticated
using (exists(select 1 from public.schedules s where s.id=schedule_id and (s.published or public.is_admin())));
drop policy if exists "admin manage assignments" on public.assignments;
create policy "admin manage assignments" on public.assignments for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- IMPORTANT: After creating the first user under Authentication > Users,
-- replace THE-ADMIN-USER-UUID below with that user's actual UUID and run:
-- insert into public.profiles(id, role) values ('THE-ADMIN-USER-UUID','admin')
-- on conflict (id) do update set role='admin';
