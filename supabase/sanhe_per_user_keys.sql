-- SANHE 员工独立 API Key 升级
-- 用途：让管理员在后台为每个员工单独分配 API Key，解决多人并发限流和分账问题。
-- 优先级：员工个人 Key > 接口分组 > .env.local 兜底
--
-- 使用方法：Supabase Dashboard > SQL Editor > New query > 粘贴 > Run

alter table public.profiles
  add column if not exists image_base_url       text,
  add column if not exists image_api_key        text,
  add column if not exists image_default_model  text,
  add column if not exists image_models         text,
  add column if not exists vision_base_url      text,
  add column if not exists vision_api_key       text,
  add column if not exists vision_default_model text,
  add column if not exists vision_models        text,
  add column if not exists api_note             text;

-- 加注释方便后续维护
comment on column public.profiles.image_api_key  is '员工独立的图片接口 API Key，优先于 api_groups';
comment on column public.profiles.vision_api_key is '员工独立的反推接口 API Key，优先于 api_groups';
comment on column public.profiles.api_note       is '员工 API Key 备注（如：这是张三的yunwu账号、有效期到 2026/6/30）';

-- 给 usage_logs 加重试次数字段，方便排查并发问题
alter table public.usage_logs
  add column if not exists attempt_count integer default 1;

-- 验证（可选）：跑完后到 Supabase Table Editor 看 profiles 表应该多出 9 个字段。
-- 如果有报错，把报错截图发出来。
