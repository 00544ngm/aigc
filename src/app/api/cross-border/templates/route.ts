import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

type Profile = {
  id: string;
  email: string | null;
  role: string;
  status: string;
};

const DEFAULT_TEMPLATE = {
  id: 'default-cross-border',
  name: '跨境商品图通用模板',
  status: 'active',
  prompt_template:
    '你是资深跨境电商图片策划师和 AI 生图提示词工程师。请根据上传的产品图，生成一段可以直接用于 AI 生图的中文提示词。要求：1. 严格保留产品主体的形状、结构、颜色、材质、品牌标识和比例；2. 适合 Amazon、Walmart、Shopify 等跨境平台商品图；3. 强化电商转化，包括干净构图、专业灯光、清晰卖点、真实质感；4. 可以优化背景、场景、道具、光照、构图，但不能改变产品本身；5. 输出最终生图指令，不要解释过程。',
  negative_prompt:
    '禁止改变产品主体结构、颜色、材质、比例；禁止添加未出现的品牌 Logo、水印、文字乱码、人脸、模特、版权角色、卡通风、低清晰度、畸变、脏乱背景。',
  default_image_count: 1,
  default_image_ratio: '1:1',
  default_image_size: '1024x1024',
  sort_order: 10,
};

function getEnv(name: string) {
  return process.env[name] || '';
}

function createAdminClient() {
  const supabaseUrl = getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('缺少 Supabase 环境变量，请检查 NEXT_PUBLIC_SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function getBearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : '';
}

async function getCurrentUser(req: NextRequest) {
  const supabaseAdmin = createAdminClient();
  const token = getBearerToken(req);

  if (!token) throw new Error('请重新登录后再操作。');

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) throw new Error(userError?.message || '登录已过期，请重新登录。');

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,email,role,status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw new Error(`读取账号资料失败：${profileError.message}`);
  if (!profile) throw new Error(`员工档案不存在：${user.email}`);
  if (profile.status !== 'active') throw new Error('账号已被禁用，请联系管理员。');

  return { user, profile: profile as Profile, supabaseAdmin };
}

function cleanTemplate(body: any) {
  const count = Number(body.defaultImageCount ?? body.default_image_count ?? 1);
  const sortOrder = Number(body.sortOrder ?? body.sort_order ?? 100);

  return {
    name: String(body.name || '').trim(),
    status: body.status === 'disabled' ? 'disabled' : 'active',
    prompt_template: String(body.promptTemplate ?? body.prompt_template ?? '').trim(),
    negative_prompt: String(body.negativePrompt ?? body.negative_prompt ?? '').trim(),
    default_image_count: Number.isFinite(count) ? Math.max(1, Math.min(10, Math.round(count))) : 1,
    default_image_ratio: String(body.defaultImageRatio ?? body.default_image_ratio ?? '1:1').trim() || '1:1',
    default_image_size: String(body.defaultImageSize ?? body.default_image_size ?? '1024x1024').trim() || '1024x1024',
    sort_order: Number.isFinite(sortOrder) ? Math.round(sortOrder) : 100,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { profile, supabaseAdmin } = await getCurrentUser(req);
    const includeDisabled = profile.role === 'admin' && req.nextUrl.searchParams.get('all') === '1';

    let query = supabaseAdmin
      .from('cross_border_templates')
      .select(
        'id,name,status,prompt_template,negative_prompt,default_image_count,default_image_ratio,default_image_size,sort_order,created_at,updated_at'
      )
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: true });

    if (!includeDisabled) query = query.eq('status', 'active');

    const { data, error } = await query;

    if (error) {
      return NextResponse.json({
        ok: true,
        templates: [DEFAULT_TEMPLATE],
        warning: `cross_border_templates 表可能还没创建，当前使用内置模板。请运行 supabase/cross_border_templates.sql。错误：${error.message}`,
      });
    }

    const templates = data && data.length ? data : [DEFAULT_TEMPLATE];

    return NextResponse.json({ ok: true, templates, isAdmin: profile.role === 'admin' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, profile, supabaseAdmin } = await getCurrentUser(req);
    if (profile.role !== 'admin') throw new Error('只有 admin 账号可以维护跨境图片专区模板。');

    const body = await req.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    const template = cleanTemplate(body);

    if (!template.name) throw new Error('请填写模板名称。');
    if (!template.prompt_template) throw new Error('请填写指令模板。');

    if (id && id !== DEFAULT_TEMPLATE.id) {
      const { data, error } = await supabaseAdmin
        .from('cross_border_templates')
        .update({ ...template, updated_by: user.id, updated_at: new Date().toISOString() })
        .eq('id', id)
        .select()
        .single();

      if (error) throw new Error(`更新跨境模板失败：${error.message}。请先运行 supabase/cross_border_templates.sql`);
      return NextResponse.json({ ok: true, template: data, message: '跨境模板已更新。' });
    }

    const { data, error } = await supabaseAdmin
      .from('cross_border_templates')
      .insert({ ...template, created_by: user.id, updated_by: user.id })
      .select()
      .single();

    if (error) throw new Error(`新增跨境模板失败：${error.message}。请先运行 supabase/cross_border_templates.sql`);
    return NextResponse.json({ ok: true, template: data, message: '跨境模板已新增。' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { profile, supabaseAdmin } = await getCurrentUser(req);
    if (profile.role !== 'admin') throw new Error('只有 admin 账号可以禁用跨境图片专区模板。');

    const id = String(req.nextUrl.searchParams.get('id') || '').trim();
    if (!id || id === DEFAULT_TEMPLATE.id) throw new Error('模板 ID 无效。');

    const { error } = await supabaseAdmin
      .from('cross_border_templates')
      .update({ status: 'disabled', updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw new Error(`禁用跨境模板失败：${error.message}`);
    return NextResponse.json({ ok: true, message: '跨境模板已禁用。' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
