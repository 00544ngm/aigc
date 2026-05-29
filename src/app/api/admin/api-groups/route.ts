import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

function getEnv(name: string) {
  return process.env[name] || '';
}

function createAdminClient() {
  const supabaseUrl = getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('缺少 Supabase 环境变量：NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY');
  }

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getBearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

async function requireAdmin(req: NextRequest) {
  const supabaseAdmin = createAdminClient();
  const token = getBearerToken(req);

  if (!token) throw new Error('未登录或 token 为空。');

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) throw new Error('登录状态失效，请重新登录。');

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,email,role,status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) throw new Error('没有读取到当前管理员资料。');
  if (profile.role !== 'admin' || profile.status !== 'active') throw new Error('当前账号不是 active admin，不能操作接口分组。');

  return { supabaseAdmin, user, profile };
}

function cleanGroup(body: any) {
  return {
    name: String(body.name || '').trim(),
    status: body.status === 'disabled' ? 'disabled' : 'active',

    image_base_url: String(body.imageBaseUrl || body.image_base_url || '').trim(),
    image_api_key: String(body.imageApiKey || body.image_api_key || '').trim(),
    image_default_model: String(body.imageDefaultModel || body.image_default_model || '').trim(),
    image_models: String(body.imageModels || body.image_models || '').trim(),
    image_size: String(body.imageSize || body.image_size || '1024x1024').trim(),
    image_note: String(body.imageNote || body.image_note || '').trim(),

    vision_base_url: String(body.visionBaseUrl || body.vision_base_url || '').trim(),
    vision_api_key: String(body.visionApiKey || body.vision_api_key || '').trim(),
    vision_default_model: String(body.visionDefaultModel || body.vision_default_model || '').trim(),
    vision_models: String(body.visionModels || body.vision_models || '').trim(),
    vision_note: String(body.visionNote || body.vision_note || '').trim(),

    updated_at: new Date().toISOString(),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { supabaseAdmin } = await requireAdmin(req);

    const { data, error } = await supabaseAdmin
      .from('api_groups')
      .select('*')
      .order('created_at', { ascending: true });

    if (error) throw new Error(`读取 api_groups 失败：${error.message}。请先运行 supabase/api_groups.sql`);

    return NextResponse.json({ ok: true, groups: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { supabaseAdmin, user } = await requireAdmin(req);
    const body = await req.json().catch(() => ({}));
    const id = String(body.id || '').trim();
    const group = cleanGroup(body);

    if (!group.name) throw new Error('请填写接口组名称，例如：三合内部 / 朋友A / 朋友B。');

    if (id) {
      const { data, error } = await supabaseAdmin
        .from('api_groups')
        .update({ ...group, updated_by: user.id })
        .eq('id', id)
        .select('*')
        .single();

      if (error) throw new Error(`更新接口组失败：${error.message}`);
      return NextResponse.json({ ok: true, group: data, message: '接口组已更新。' });
    }

    const { data, error } = await supabaseAdmin
      .from('api_groups')
      .insert({ ...group, created_by: user.id, updated_by: user.id })
      .select('*')
      .single();

    if (error) throw new Error(`新增接口组失败：${error.message}`);
    return NextResponse.json({ ok: true, group: data, message: '接口组已新增。' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const { supabaseAdmin } = await requireAdmin(req);
    const { searchParams } = new URL(req.url);
    const id = String(searchParams.get('id') || '').trim();

    if (!id) throw new Error('缺少接口组 ID。');

    const { error } = await supabaseAdmin
      .from('api_groups')
      .update({ status: 'disabled', updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw new Error(`禁用接口组失败：${error.message}`);
    return NextResponse.json({ ok: true, message: '接口组已禁用。' });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
