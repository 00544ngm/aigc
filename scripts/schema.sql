create extension if not exists pgcrypto;

create table if not exists public.auth_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  password_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.api_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active' check (status in ('active', 'disabled')),
  image_base_url text,
  image_api_key text,
  image_default_model text,
  image_models text,
  image_size text default '1024x1024',
  image_note text,
  vision_base_url text,
  vision_api_key text,
  vision_default_model text,
  vision_models text,
  vision_note text,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.profiles (
  id uuid primary key references public.auth_users(id) on delete cascade,
  username text not null unique,
  full_name text,
  role text not null default 'employee' check (role in ('admin', 'employee')),
  status text not null default 'active' check (status in ('active', 'disabled')),
  api_group_id uuid references public.api_groups(id),
  image_base_url text,
  image_api_key text,
  image_default_model text,
  image_models text,
  vision_base_url text,
  vision_api_key text,
  vision_default_model text,
  vision_models text,
  api_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.auth_users(id) on delete set null,
  username text,
  action text not null,
  model text,
  image_count integer not null default 0,
  prompt text,
  result_url text,
  api_group_id uuid references public.api_groups(id),
  api_group_name text,
  attempt_count integer not null default 1,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.cross_border_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active' check (status in ('active', 'disabled')),
  prompt_template text not null default '',
  negative_prompt text not null default '',
  default_image_count integer not null default 1,
  default_image_ratio text not null default '1:1',
  default_image_size text not null default '1024x1024',
  sort_order integer not null default 100,
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.auth_users add column if not exists username text;
alter table public.profiles add column if not exists username text;
alter table public.usage_logs add column if not exists username text;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'auth_users' and column_name = 'email'
  ) then
    alter table public.auth_users alter column email drop not null;
  end if;
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'email'
  ) then
    alter table public.profiles alter column email drop not null;
  end if;
end $$;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'auth_users' and column_name = 'email'
  ) then
    update public.auth_users
    set username = lower(regexp_replace(split_part(email, '@', 1), '[^a-z0-9_-]', '_', 'g'))
    where username is null or username = '';
  end if;
end $$;

update public.auth_users
set username = 'user_' || replace(id::text, '-', '')
where username is null or username = '';

update public.profiles p
set username = u.username
from public.auth_users u
where p.id = u.id and (p.username is null or p.username = '');

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'email'
  ) then
    update public.profiles
    set username = lower(regexp_replace(split_part(email, '@', 1), '[^a-z0-9_-]', '_', 'g'))
    where username is null or username = '';
  end if;
end $$;

update public.profiles
set username = 'user_' || replace(id::text, '-', '')
where username is null or username = '';

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'usage_logs' and column_name = 'email'
  ) then
    update public.usage_logs
    set username = lower(regexp_replace(split_part(email, '@', 1), '[^a-z0-9_-]', '_', 'g'))
    where username is null or username = '';
  end if;
end $$;

alter table public.auth_users alter column username set not null;
alter table public.profiles alter column username set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.auth_users'::regclass and conname = 'auth_users_username_key'
  ) then
    alter table public.auth_users add constraint auth_users_username_key unique (username);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_username_key'
  ) then
    alter table public.profiles add constraint profiles_username_key unique (username);
  end if;
end $$;

create index if not exists idx_auth_users_username on public.auth_users(username);
create index if not exists idx_profiles_username on public.profiles(username);
create index if not exists idx_profiles_status on public.profiles(status);
create index if not exists idx_profiles_api_group_id on public.profiles(api_group_id);
create index if not exists idx_api_groups_status on public.api_groups(status);
create index if not exists idx_usage_logs_user_id on public.usage_logs(user_id);
create index if not exists idx_usage_logs_created_at on public.usage_logs(created_at desc);
create index if not exists idx_usage_logs_api_group_id on public.usage_logs(api_group_id);
create index if not exists idx_cross_border_templates_status on public.cross_border_templates(status);
create index if not exists idx_cross_border_templates_sort_order on public.cross_border_templates(sort_order);
