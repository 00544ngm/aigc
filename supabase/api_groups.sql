-- SANHE 接口分组升级表
-- 用途：让不同员工/朋友绑定不同 API Key，方便分账和隔离成本。

create extension if not exists pgcrypto;

create table if not exists public.api_groups (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  status text not null default 'active',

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
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.profiles
add column if not exists api_group_id uuid references public.api_groups(id);

alter table public.usage_logs
add column if not exists api_group_id uuid references public.api_groups(id),
add column if not exists api_group_name text;

create index if not exists idx_profiles_api_group_id on public.profiles(api_group_id);
create index if not exists idx_usage_logs_api_group_id on public.usage_logs(api_group_id);
create index if not exists idx_api_groups_status on public.api_groups(status);

-- 可选：创建一个空的默认接口组。你也可以在后台新增。
insert into public.api_groups (
  name,
  status,
  image_base_url,
  image_default_model,
  image_models,
  image_size,
  image_note,
  vision_base_url,
  vision_default_model,
  vision_models,
  vision_note
)
select
  '三合内部接口',
  'active',
  'https://yunwu.ai/v1',
  'gpt-image-2-all',
  'gpt-image-2-all,gpt-image-2',
  '1024x1024',
  '图片生成模型：用于图生图、批量定向、局部修改。请在后台补充 API Key。',
  'https://yunwu.ai/v1',
  'gemini-3.1-pro-preview',
  'gemini-3.1-pro-preview,gemini-3-flash-preview,gemini-3.1-flash-lite-preview',
  '文字/识图模型：用于反推提示词、图片分析。请在后台补充 API Key。'
where not exists (select 1 from public.api_groups limit 1);
