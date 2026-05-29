import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  status: string;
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
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

async function getCurrentUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

  if (!token) {
    throw new Error('NO_ACCESS_TOKEN：接口配置请求没有携带登录 token');
  }

  const supabaseAdmin = createAdminClient();

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) {
    throw new Error(userError?.message || 'INVALID_TOKEN：登录 token 无效');
  }

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,email,full_name,role,status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(`读取 profiles 失败：${profileError.message}`);
  }

  if (!profile) {
    throw new Error(`profiles 表里没有当前账号：${user.email}`);
  }

  if (profile.status !== 'active') {
    throw new Error(`账号状态不是 active，当前状态：${profile.status}`);
  }

  return {
    user,
    profile: profile as Profile,
    supabaseAdmin,
  };
}

function fallbackSettings() {
  return {
    image: {
      baseUrl: getEnv('IMAGE_API_BASE_URL'),
      apiKey: getEnv('IMAGE_API_KEY'),
      defaultModel: getEnv('IMAGE_MODEL') || 'gpt-image-2-all',
      models: getEnv('IMAGE_MODELS') || getEnv('IMAGE_MODEL') || 'gpt-image-2-all',
      size: getEnv('IMAGE_SIZE') || '1024x1024',
      note: '图片生成模型：用于图生图、批量定向、局部修改',
    },
    vision: {
      baseUrl: getEnv('VISION_API_BASE_URL'),
      apiKey: getEnv('VISION_API_KEY'),
      defaultModel: getEnv('VISION_MODEL') || 'gemini-3.1-pro-preview',
      models: getEnv('VISION_MODELS') || getEnv('VISION_MODEL') || 'gemini-3.1-pro-preview',
      size: '',
      note: '文字/识图模型：用于反推提示词、图片分析',
    },
  };
}

function rowToConfig(row: any, fallback: any, exposeKey: boolean) {
  return {
    baseUrl: row?.base_url || fallback.baseUrl || '',
    apiKey: exposeKey ? row?.api_key || fallback.apiKey || '' : '',
    defaultModel: row?.default_model || fallback.defaultModel || '',
    models: row?.models || fallback.models || '',
    size: row?.size || fallback.size || '',
    note: row?.note || fallback.note || '',
  };
}

export async function GET(req: NextRequest) {
  try {
    const { profile, supabaseAdmin } = await getCurrentUser(req);
    const fallback = fallbackSettings();
    const exposeKey = profile.role === 'admin';

    const { data, error } = await supabaseAdmin
      .from('api_settings')
      .select('id,base_url,api_key,default_model,models,size,note,updated_at')
      .in('id', ['image', 'vision']);

    if (error) {
      return NextResponse.json({
        image: rowToConfig(null, fallback.image, exposeKey),
        vision: rowToConfig(null, fallback.vision, exposeKey),
        warning: `api_settings 表可能还没创建，当前使用 .env.local。错误：${error.message}`,
      });
    }

    const imageRow = (data || []).find((item: any) => item.id === 'image');
    const visionRow = (data || []).find((item: any) => item.id === 'vision');

    return NextResponse.json({
      image: rowToConfig(imageRow, fallback.image, exposeKey),
      vision: rowToConfig(visionRow, fallback.vision, exposeKey),
      isAdmin: exposeKey,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const { user, profile, supabaseAdmin } = await getCurrentUser(req);

    if (profile.role !== 'admin') {
      throw new Error('只有 admin 账号可以修改接口配置。');
    }

    const body = await req.json().catch(() => ({}));

    const image = body.image || {};
    const vision = body.vision || {};

    const rows = [
      {
        id: 'image',
        base_url: String(image.baseUrl || '').trim(),
        api_key: String(image.apiKey || '').trim(),
        default_model: String(image.defaultModel || '').trim(),
        models: String(image.models || '').trim(),
        size: String(image.size || '').trim(),
        note: String(image.note || '').trim(),
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
      {
        id: 'vision',
        base_url: String(vision.baseUrl || '').trim(),
        api_key: String(vision.apiKey || '').trim(),
        default_model: String(vision.defaultModel || '').trim(),
        models: String(vision.models || '').trim(),
        size: String(vision.size || '').trim(),
        note: String(vision.note || '').trim(),
        updated_by: user.id,
        updated_at: new Date().toISOString(),
      },
    ];

    const { error } = await supabaseAdmin.from('api_settings').upsert(rows, {
      onConflict: 'id',
    });

    if (error) {
      throw new Error(`保存 api_settings 失败：${error.message}。请先运行 supabase/api_settings.sql`);
    }

    return NextResponse.json({
      ok: true,
      message: '接口配置已保存',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
