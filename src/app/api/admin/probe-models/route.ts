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
    throw new Error('缺少 Supabase 环境变量');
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
  if (!token) throw new Error('未登录或 token 为空');

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);
  if (userError || !user) throw new Error('登录状态失效，请重新登录');

  const { data: profile, error } = await supabaseAdmin
    .from('profiles')
    .select('id,role,status')
    .eq('id', user.id)
    .maybeSingle();
  if (error || !profile) throw new Error('没有读取到管理员资料');
  if (profile.role !== 'admin' || profile.status !== 'active') {
    throw new Error('当前账号不是 active admin，不能探测模型');
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin(req);
    const body = await req.json().catch(() => ({}));
    const baseUrl = String(body.baseUrl || '').trim().replace(/\/+$/, '');
    const apiKey = String(body.apiKey || '').trim();

    if (!baseUrl) throw new Error('请先填写 Base URL（例如 https://yunwu.ai/v1）');
    if (!apiKey) throw new Error('请先填写 API Key');

    const url = `${baseUrl}/models`;

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);

    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        throw new Error(`请求超时（30 秒），无法连接 ${url}。请检查 Base URL 是否正确。`);
      }
      throw new Error(`无法访问 ${url}：${err?.message || String(err)}`);
    } finally {
      clearTimeout(timer);
    }

    const rawText = await res.text();
    let json: any = {};
    try {
      json = rawText ? JSON.parse(rawText) : {};
    } catch {
      json = { raw: rawText };
    }

    if (!res.ok) {
      throw new Error(
        json?.error?.message ||
          json?.message ||
          json?.error ||
          json?.raw ||
          `读取模型列表失败 HTTP ${res.status}`
      );
    }

    // 解析 OpenAI 兼容格式
    let models: string[] = [];
    if (Array.isArray(json?.data)) {
      models = json.data
        .map((m: any) => (typeof m === 'string' ? m : m.id || m.name))
        .filter(Boolean);
    } else if (Array.isArray(json?.models)) {
      models = json.models
        .map((m: any) => (typeof m === 'string' ? m : m.id || m.name))
        .filter(Boolean);
    } else if (Array.isArray(json)) {
      models = json
        .map((m: any) => (typeof m === 'string' ? m : m.id || m.name))
        .filter(Boolean);
    }

    if (!models.length) {
      throw new Error(`接口返回但没有识别到模型列表：${JSON.stringify(json).slice(0, 400)}`);
    }

    // 去重 + 字母排序
    models = Array.from(new Set(models)).sort();

    // 智能识别可能的图片模型 / 文本模型（用关键词匹配）
    const imageKeywords = ['image', 'imagen', 'dall', 'flux', 'sd-', 'sdxl', 'midjourney', 'mj-', 'gpt-image', 'kolors', 'recraft'];
    const visionKeywords = ['gpt-4', 'gpt-5', 'gemini', 'claude', 'qwen-vl', 'glm', 'vl-', '-vl', 'vision', 'gemini-3', 'gemini-2'];

    const imageModels = models.filter((m) => {
      const lower = m.toLowerCase();
      return imageKeywords.some((k) => lower.includes(k));
    });

    const visionModels = models.filter((m) => {
      const lower = m.toLowerCase();
      return visionKeywords.some((k) => lower.includes(k));
    });

    return NextResponse.json({
      ok: true,
      count: models.length,
      models,
      suggestedImageModels: imageModels,
      suggestedVisionModels: visionModels,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
