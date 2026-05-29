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
    auth: { persistSession: false, autoRefreshToken: false },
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
  if (profile.role !== 'admin' || profile.status !== 'active')
    throw new Error('当前账号不是 active admin，不能修改员工资料。');

  return { supabaseAdmin };
}

export async function POST(req: NextRequest) {
  try {
    const { supabaseAdmin } = await requireAdmin(req);
    const body = await req.json().catch(() => ({}));

    const id = String(body.id || '').trim();
    const email = String(body.email || '').trim().toLowerCase();

    if (!id && !email) throw new Error('缺少员工 id 或 email。');

    const updates: any = { updated_at: new Date().toISOString() };

    // 基础字段
    if (body.role === 'admin' || body.role === 'employee') updates.role = body.role;
    if (body.status === 'active' || body.status === 'disabled') updates.status = body.status;
    if (typeof body.fullName === 'string') updates.full_name = body.fullName.trim() || null;
    if ('apiGroupId' in body) updates.api_group_id = body.apiGroupId ? String(body.apiGroupId) : null;

    // 员工独立 Key 字段（来自 sanhe_per_user_keys.sql）
    if ('imageBaseUrl' in body)
      updates.image_base_url = body.imageBaseUrl ? String(body.imageBaseUrl).trim() : null;
    if ('imageApiKey' in body)
      updates.image_api_key = body.imageApiKey ? String(body.imageApiKey).trim() : null;
    if ('imageDefaultModel' in body)
      updates.image_default_model = body.imageDefaultModel ? String(body.imageDefaultModel).trim() : null;
    if ('imageModels' in body)
      updates.image_models = body.imageModels ? String(body.imageModels).trim() : null;

    if ('visionBaseUrl' in body)
      updates.vision_base_url = body.visionBaseUrl ? String(body.visionBaseUrl).trim() : null;
    if ('visionApiKey' in body)
      updates.vision_api_key = body.visionApiKey ? String(body.visionApiKey).trim() : null;
    if ('visionDefaultModel' in body)
      updates.vision_default_model = body.visionDefaultModel ? String(body.visionDefaultModel).trim() : null;
    if ('visionModels' in body)
      updates.vision_models = body.visionModels ? String(body.visionModels).trim() : null;

    if ('apiNote' in body)
      updates.api_note = body.apiNote ? String(body.apiNote).trim() : null;

    // === 自动剔除"列不存在"字段并重试，最多 12 次 ===
    // 即使数据库没跑迁移，已有的字段照样能保存，缺的字段会被跳过并提示用户。
    const skippedFields: string[] = [];
    const workingUpdates: any = { ...updates };
    let lastError: any = null;

    for (let attempt = 0; attempt < 12; attempt++) {
      const keys = Object.keys(workingUpdates).filter((k) => k !== 'updated_at');
      if (keys.length === 0) {
        throw new Error(
          `❌ 所有要更新的字段在 profiles 表都不存在。请到 Supabase Dashboard → SQL Editor 运行 supabase/sanhe_per_user_keys.sql。已跳过：${skippedFields.join(', ')}`
        );
      }

      let query = supabaseAdmin.from('profiles').update(workingUpdates);
      query = id ? query.eq('id', id) : query.eq('email', email);

      const { error } = await query;

      if (!error) {
        // 成功
        return NextResponse.json({
          ok: true,
          message: '员工资料已更新。',
          warning: skippedFields.length > 0
            ? `⚠️ 以下字段在数据库不存在，已跳过未保存：${skippedFields.join(', ')}。请到 Supabase 跑 supabase/sanhe_per_user_keys.sql 让这些字段生效。`
            : undefined,
          skippedFields,
        });
      }

      lastError = error;
      const msg = error.message || '';

      // 尝试从错误信息提取缺失的列名
      // Supabase / PostgREST 常见错误格式：
      //   "Could not find the 'api_note' column of 'profiles' in the schema cache"
      //   "column profiles.api_note does not exist"
      const m1 = msg.match(/Could not find the ['"`]?(\w+)['"`]? column/);
      const m2 = msg.match(/column ['"`]?(?:\w+\.)?(\w+)['"`]?.*?does not exist/);
      const missing = m1?.[1] || m2?.[1];

      if (missing && missing in workingUpdates) {
        skippedFields.push(missing);
        delete workingUpdates[missing];
        continue; // 再试一次
      }

      // 不是字段缺失错误，直接抛出
      break;
    }

    // 走到这里说明重试用尽或非字段错误
    const finalMsg = lastError?.message || '未知错误';
    if (finalMsg.includes('column') || finalMsg.includes('Could not find')) {
      throw new Error(
        `❌ 保存失败：数据库表 profiles 缺少字段。请到 Supabase Dashboard → SQL Editor 粘贴运行 supabase/sanhe_per_user_keys.sql。\n\n已跳过：${skippedFields.join(', ') || '（无）'}\n原始错误：${finalMsg}`
      );
    }
    throw new Error(`更新员工资料失败：${finalMsg}`);
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
