-- SANHE cross-border image templates
-- 在 Supabase SQL Editor 里运行一次即可。
-- 作用：让管理员在后台维护“跨境图片专区”的识图/生图指令模板。

create extension if not exists pgcrypto;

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
  created_by uuid null,
  updated_by uuid null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_cross_border_templates_status on public.cross_border_templates(status);
create index if not exists idx_cross_border_templates_sort_order on public.cross_border_templates(sort_order);

insert into public.cross_border_templates (
  name,
  status,
  prompt_template,
  negative_prompt,
  default_image_count,
  default_image_ratio,
  default_image_size,
  sort_order
)
select
  '跨境商品图通用模板',
  'active',
  '你是资深跨境电商图片策划师和 AI 生图提示词工程师。请根据上传的产品图，生成一段可以直接用于 AI 生图的中文提示词。要求：1. 严格保留产品主体的形状、结构、颜色、材质、品牌标识和比例；2. 适合 Amazon、Walmart、Shopify 等跨境平台商品图；3. 强化电商转化，包括干净构图、专业灯光、清晰卖点、真实质感；4. 可以优化背景、场景、道具、光照、构图，但不能改变产品本身；5. 输出最终生图指令，不要解释过程。',
  '禁止改变产品主体结构、颜色、材质、比例；禁止添加未出现的品牌 Logo、水印、文字乱码、人脸、模特、版权角色、卡通风、低清晰度、畸变、脏乱背景。',
  1,
  '1:1',
  '1024x1024',
  10
where not exists (select 1 from public.cross_border_templates limit 1);
