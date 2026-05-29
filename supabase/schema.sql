-- SANHE AI Image Tool 数据库初始化 SQL
-- 使用方法：Supabase Dashboard > SQL Editor > New query > 粘贴本文件全部内容 > Run

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  name text,
  role text not null default 'user' check (role in ('user', 'leader', 'admin')),
  is_active boolean not null default true,
  daily_limit integer not null default 200,
  created_at timestamptz not null default now()
);

create table if not exists public.usage_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete set null,
  user_email text,
  module text not null,
  model text,
  prompt text,
  image_count integer not null default 1,
  status text not null check (status in ('success', 'failed')),
  error_message text,
  duration_ms integer,
  result_count integer not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists idx_usage_logs_user_id on public.usage_logs(user_id);
create index if not exists idx_usage_logs_created_at on public.usage_logs(created_at desc);
create index if not exists idx_usage_logs_status on public.usage_logs(status);

alter table public.profiles enable row level security;
alter table public.usage_logs enable row level security;

-- 用户只能读自己的 profile
create policy "read own profile" on public.profiles
  for select using (auth.uid() = id);

-- 用户只能读自己的 usage log
create policy "read own usage logs" on public.usage_logs
  for select using (auth.uid() = user_id);

-- 下面这个触发器会在 Auth 新增用户时自动创建 profile
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer set search_path = public
as $$
begin
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'name', split_part(new.email, '@', 1)), 'user')
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

-- 把某个账号设置为管理员示例：
-- update public.profiles set role = 'admin' where email = '你的管理员邮箱@example.com';
