-- SANHE API Settings table
-- 在 Supabase SQL Editor 里运行一次即可。
-- 作用：让工作台可以在页面里维护图片模型 / 反推模型的 Base URL、API Key、模型名和备注。

create table if not exists public.api_settings (
  id text primary key check (id in ('image', 'vision')),
  base_url text not null default '',
  api_key text not null default '',
  default_model text not null default '',
  models text not null default '',
  size text not null default '',
  note text not null default '',
  updated_by uuid null,
  updated_at timestamptz not null default now()
);

insert into public.api_settings (id, base_url, api_key, default_model, models, size, note)
values
  ('image', '', '', 'gpt-image-2-all', 'gpt-image-2-all', '1024x1024', '图片生成模型：用于图生图、批量定向、局部修改'),
  ('vision', '', '', 'gemini-3.1-pro-preview', 'gemini-3.1-pro-preview', '', '文字/识图模型：用于反推提示词、图片分析')
on conflict (id) do nothing;
