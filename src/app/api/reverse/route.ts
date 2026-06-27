import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { cleanupOldUsageLogs } from '@/lib/usageLogs';
import { buildUsageLogPrompt } from '@/lib/usageLogDetails';

export const dynamic = 'force-dynamic';

type Profile = {
  id: string;
  username: string | null;
  full_name: string | null;
  role: string;
  status: string;
  api_group_id?: string | null;
  vision_base_url?: string | null;
  vision_api_key?: string | null;
  vision_default_model?: string | null;
  vision_models?: string | null;
};

type ApiConfig = {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string;
  groupId?: string | null;
  groupName?: string | null;
  source: 'user' | 'group' | 'env';
};

function getEnv(name: string) {
  return process.env[name] || '';
}

function joinUrl(base: string, path: string) {
  return `${base.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ===================================================================
// 【文字/视觉接口 · 并发与重试】可用环境变量覆盖
// ===================================================================
function envInt(name: string, def: number, min: number, max: number) {
  const v = parseInt(process.env[name] || '', 10);
  if (!Number.isFinite(v)) return def;
  return Math.min(max, Math.max(min, v));
}

// 全局并发闸门：整个进程同时打到「文字/视觉模型」上游的请求总数上限。
// 批量生成多个方案指令时，就是靠它把瞬时并发压住，避免上游「负载已饱和」。
const REVERSE_MAX_CONCURRENCY = envInt('REVERSE_MAX_CONCURRENCY', 2, 1, 16);
const REVERSE_MAX_RETRIES = envInt('REVERSE_MAX_RETRIES', 4, 0, 10);
const REVERSE_TIMEOUT_MS = envInt('REVERSE_TIMEOUT_MS', 90000, 20000, 300000);

class Semaphore {
  private max: number;
  private active = 0;
  private queue: Array<() => void> = [];
  constructor(max: number) {
    this.max = Math.max(1, max);
  }
  private acquire(): Promise<void> {
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => this.queue.push(resolve));
  }
  private release() {
    const next = this.queue.shift();
    if (next) next();
    else this.active = Math.max(0, this.active - 1);
  }
  async run<T>(fn: () => Promise<T>): Promise<T> {
    await this.acquire();
    try {
      return await fn();
    } finally {
      this.release();
    }
  }
}

const __rg = globalThis as unknown as { __sanheReverseLimiter?: Semaphore };
const reverseLimiter: Semaphore =
  __rg.__sanheReverseLimiter || (__rg.__sanheReverseLimiter = new Semaphore(REVERSE_MAX_CONCURRENCY));

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

// 上游过载/限流的判定：很多网关在「负载已饱和」时会用 HTTP 200 包一个错误体返回，
// 必须连响应体一起看，否则会把过载错误当成功直接抛给用户、且不重试。
function isOverloadResponse(status: number, json: any, rawText: string): boolean {
  if (RETRYABLE_STATUS.has(status)) return true;
  const blob = `${rawText || ''} ${JSON.stringify(json || {})}`.toLowerCase();
  const keywords = [
    '负载已饱和', '已饱和', '负载', '繁忙', '限流', '请稍后', '稍后再试', '超时',
    'overload', 'rate limit', 'rate_limit', 'too many', 'server busy', 'busy',
    'capacity', 'try again', 'temporarily', 'unavailable', 'saturat',
  ];
  // 仅当响应里确实带有错误标记 + 过载关键词时才判为可重试，避免误伤正常文本。
  const looksLikeError = !!(json?.error || json?.message || json?.raw) || status >= 400;
  return looksLikeError && keywords.some((k) => blob.includes(k));
}

function computeBackoff(attempt: number, retryAfter: string | null): number {
  const ra = retryAfter ? parseInt(retryAfter, 10) : NaN;
  if (Number.isFinite(ra) && ra > 0) {
    return Math.min(ra * 1000, 60000) + Math.floor(Math.random() * 500);
  }
  const base = 1500 * Math.pow(2, attempt); // 1.5s, 3s, 6s, 12s, 24s
  return Math.min(base, 20000) + Math.floor(Math.random() * 1000);
}

function createAdminClient() {
  return getSupabaseAdmin();
}

async function getCurrentUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';

  if (!token) throw new Error('请重新登录后再操作');

  const supabaseAdmin = createAdminClient();

  const {
    data: { user },
    error: userError,
  } = await supabaseAdmin.auth.getUser(token);

  if (userError || !user) throw new Error(userError?.message || '登录已过期，请重新登录');

  // 第一步：只读基础字段（绝对存在）
  const { data: baseProfile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,username,full_name,role,status,api_group_id')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw new Error(`读取账号资料失败：${profileError.message}`);
  if (!baseProfile) throw new Error(`员工档案不存在：${user.username}`);
  if (baseProfile.status !== 'active') throw new Error('账号已被禁用，请联系管理员');

  // 第二步：容错读员工 Key 字段（未跑迁移时为空）
  let keyData: Partial<Profile> = {};
  try {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select('vision_base_url,vision_api_key,vision_default_model,vision_models')
      .eq('id', user.id)
      .maybeSingle();
    if (!error && data) keyData = data as Partial<Profile>;
  } catch {}

  const profile: Profile = { ...baseProfile, ...keyData };

  return { user, profile, supabaseAdmin };
}

async function getApiConfig(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  profile: Profile
): Promise<ApiConfig> {
  // ① 员工个人 Key
  if (profile.vision_api_key && profile.vision_base_url) {
    return {
      baseUrl: profile.vision_base_url,
      apiKey: profile.vision_api_key,
      defaultModel: profile.vision_default_model || 'gemini-3.1-pro-preview',
      models: profile.vision_models || profile.vision_default_model || '',
      groupId: null,
      groupName: `员工 ${profile.username || ''} 个人 Key`,
      source: 'user',
    };
  }

  // ② 接口分组
  try {
    let group: any = null;

    if (profile.api_group_id) {
      const { data } = await supabaseAdmin
        .from('api_groups')
        .select('*')
        .eq('id', profile.api_group_id)
        .maybeSingle();
      group = data;
    }

    if (!group) {
      const { data } = await supabaseAdmin
        .from('api_groups')
        .select('*')
        .eq('status', 'active')
        .order('created_at', { ascending: true })
        .limit(1)
        .maybeSingle();
      group = data;
    }

    if (group && group.status !== 'disabled' && group.vision_api_key) {
      return {
        baseUrl: group.vision_base_url || getEnv('VISION_API_BASE_URL'),
        apiKey: group.vision_api_key,
        defaultModel: group.vision_default_model || 'gemini-3.1-pro-preview',
        models: group.vision_models || group.vision_default_model || '',
        groupId: group.id,
        groupName: group.name,
        source: 'group',
      };
    }
  } catch {}

  // ③ .env 兜底
  return {
    baseUrl: getEnv('VISION_API_BASE_URL'),
    apiKey: getEnv('VISION_API_KEY'),
    defaultModel: getEnv('VISION_MODEL') || 'gemini-3.1-pro-preview',
    models: getEnv('VISION_MODELS') || getEnv('VISION_MODEL') || '',
    groupId: null,
    groupName: '.env.local 兜底配置',
    source: 'env',
  };
}

async function fetchWithTimeout(url: string, options: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`反推 API 响应超时（${Math.round(timeoutMs / 1000)} 秒），请稍后重试`);
    }
    throw new Error(`网络请求失败：${err?.message || String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

// 经过「全局闸门 + 强重试」的视觉接口调用：
// - 先抢全局名额，进程内同时打到上游的请求被限制（默认 2），从根上避免饱和；
// - 重试覆盖 4xx/5xx、超时、网络错误，以及「HTTP 200 但体内是过载错误」的情况；
// - 指数退避 + 随机抖动，打散同时重试的惊群。
async function callVisionWithRetry(
  url: string,
  options: RequestInit,
  timeoutMs = REVERSE_TIMEOUT_MS,
  maxRetries = REVERSE_MAX_RETRIES
): Promise<{ json: any; attempts: number }> {
  return reverseLimiter.run(async () => {
    let lastError: any = null;
    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const res = await fetchWithTimeout(url, options, timeoutMs);
        const rawText = await res.text();
        let json: any = {};
        try {
          json = rawText ? JSON.parse(rawText) : {};
        } catch {
          json = { raw: rawText };
        }

        const overloaded = isOverloadResponse(res.status, json, rawText);
        if ((!res.ok || overloaded) && attempt < maxRetries) {
          await sleep(computeBackoff(attempt, res.headers.get('retry-after')));
          continue;
        }

        if (!res.ok || overloaded) {
          const msg =
            json?.error?.message || json?.message || json?.error || json?.raw ||
            `反推接口失败 HTTP ${res.status}`;
          throw new Error(`${msg}（已重试 ${attempt + 1} 次）`);
        }

        return { json, attempts: attempt + 1 };
      } catch (err: any) {
        lastError = err;
        if (attempt < maxRetries) {
          await sleep(computeBackoff(attempt, null));
          continue;
        }
      }
    }
    throw lastError || new Error('请求失败');
  });
}

function extractText(json: any) {
  const content = json?.choices?.[0]?.message?.content;

  if (typeof content === 'string') return content;

  if (Array.isArray(content)) {
    return content
      .map((item: any) => {
        if (typeof item === 'string') return item;
        return item?.text || item?.content || '';
      })
      .filter(Boolean)
      .join('\n');
  }

  const geminiText =
    json?.candidates?.[0]?.content?.parts
      ?.map((part: any) => part?.text || '')
      ?.filter(Boolean)
      ?.join('\n') || '';

  if (geminiText) return geminiText;

  return '';
}

/**
 * 结构化反推 system prompt：强制按 9 个字段输出，避免松散描述
 */
const STRUCTURED_REVERSE_SYSTEM_PROMPT = `你是 Walmart US 跨境电商图片分析师 + 生图提示词工程师。
你的任务：根据用户上传的图片，输出一段可以直接复制到 AI 生图工具的中文提示词。

【输出要求】
1. 严格按以下结构输出，每条独立成段，不要省略：
   - 主体识别：（产品名称、品类、用途）
   - 主体形状：（外形结构、关键部件）
   - 主体颜色：（主色 / 辅色 / 配色比例）
   - 主体材质：（金属 / 塑料 / 木质 / 布艺 / 玻璃 等，含表面质感）
   - 比例尺寸：（参考人手 / 桌面 / 物品的体积感）
   - 构图视角：（俯视 / 平视 / 45 度 / 特写 等）
   - 背景设置：（纯色 / 场景 / 颜色 / 道具）
   - 光照氛围：（自然光 / 棚拍 / 顶光 / 侧光 / 暖光 / 冷光）
   - 卖点表达：（突出哪些卖点：质感 / 实用 / 礼盒 / 大尺寸 等）

2. 最后追加一行【硬性约束】：保留主体形状、颜色、材质、品牌标识与比例不变，仅可优化背景、构图、光照与卖点表达。

3. 只输出最终提示词文本，不要解释过程、不要 Markdown 标题、不要加 "好的我开始分析" 之类前言。
4. 全程使用中文。
5. 禁止猜测品牌名、产品型号、人物身份等不确定信息。`;

export async function POST(req: NextRequest) {
  try {
    const { user, profile, supabaseAdmin } = await getCurrentUser(req);
    await cleanupOldUsageLogs(supabaseAdmin);
    const body = await req.json().catch(() => ({}));

    const visionConfig = await getApiConfig(supabaseAdmin, profile);

    const imageBase64 = String(body.imageBase64 || body.image || '').trim();
    const imageInputs = Array.isArray(body.images)
      ? body.images.map((item: any) => String(item || '').trim()).filter(Boolean)
      : [];
    const inputImages = imageInputs.length ? imageInputs : imageBase64 ? [imageBase64] : [];
    const instructionTemplate = String(body.instructionTemplate || body.prompt || '').trim();
    const model = String(
      body.model || visionConfig.defaultModel || 'gemini-3.1-pro-preview'
    );

    // 可选：调用方自定义 system prompt。
    // 反推 tab 不传 → 用默认的结构化 system prompt（行为不变）；
    // 跨境专区传 → 用「后台模板为主 + 红线约束」的精简版。
    const customSystemPrompt = String(body.systemPrompt || '').trim();
    const systemPrompt = customSystemPrompt || STRUCTURED_REVERSE_SYSTEM_PROMPT;

    if (!inputImages.length) throw new Error('请先上传图片，再进行反推指令');

    const mockEnv = getEnv('AI_MOCK_MODE').trim().toLowerCase();
    const isMockMode = mockEnv === 'true' || mockEnv === '1';

    const finalInstruction =
      instructionTemplate ||
      '请根据上传图片输出结构化生图提示词，覆盖主体、形状、颜色、材质、比例、构图、背景、光照、卖点 9 个维度。';
    const usagePrompt = buildUsageLogPrompt({
      module: 'reverse_prompt',
      rawPrompt: finalInstruction,
      sentPrompts: [{ label: '反推识图指令', prompt: finalInstruction }],
    });

    // ---------- MOCK 模式 ----------
    if (isMockMode) {
      const mockPrompt = [
        '【反推生图指令 · MOCK】',
        '主体识别：示例产品（具体类型）',
        '主体形状：示例形状描述',
        '主体颜色：主色 #xxx / 辅色 #xxx',
        '主体材质：示例材质',
        '比例尺寸：示例尺寸描述',
        '构图视角：示例视角',
        '背景设置：示例背景',
        '光照氛围：示例光照',
        '卖点表达：示例卖点',
        '',
        '【硬性约束】保留主体形状、颜色、材质、品牌标识与比例不变，仅可优化背景、构图、光照与卖点表达。',
        '',
        `【员工补充】${finalInstruction}`,
      ].join('\n');

      await supabaseAdmin.from('usage_logs').insert({
        user_id: profile.id,
        username: profile.username || user.username,
        action: 'reverse_prompt',
        model,
        image_count: 0,
        prompt: usagePrompt,
        result_url: null,
        api_group_id: visionConfig.groupId || null,
        api_group_name: visionConfig.groupName || null,
        metadata: { mock: true, keySource: visionConfig.source },
      });

      return NextResponse.json({
        ok: true,
        mock: true,
        prompt: mockPrompt,
        keySource: visionConfig.source,
        keySourceName: visionConfig.groupName,
      });
    }

    // ---------- 真实接口 ----------
    const { baseUrl, apiKey } = visionConfig;

    if (!baseUrl || !apiKey) {
      throw new Error(
        '当前账号未配置反推 API Key。请联系管理员到「账号管理」为该账号分配 API Key。'
      );
    }

    const { json, attempts } = await callVisionWithRetry(
      joinUrl(baseUrl, '/chat/completions'),
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.15,
          messages: [
            { role: 'system', content: systemPrompt },
            {
              role: 'user',
              content: [
                { type: 'text', text: finalInstruction },
                ...inputImages.map((url: string) => ({ type: 'image_url', image_url: { url } })),
              ],
            },
          ],
        }),
      }
    );

    const prompt = extractText(json).trim();
    if (!prompt) {
      throw new Error(`接口已返回但没识别到文本：${JSON.stringify(json).slice(0, 300)}`);
    }

    await supabaseAdmin.from('usage_logs').insert({
      user_id: profile.id,
      username: profile.username || user.username,
      action: 'reverse_prompt',
      model,
      image_count: 0,
      prompt: usagePrompt,
      result_url: null,
      api_group_id: visionConfig.groupId || null,
      api_group_name: visionConfig.groupName || null,
      attempt_count: attempts,
      metadata: {
        mock: false,
        keySource: visionConfig.source,
        attempts,
      },
    });

    return NextResponse.json({
      ok: true,
      mock: false,
      prompt,
      keySource: visionConfig.source,
      keySourceName: visionConfig.groupName,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
