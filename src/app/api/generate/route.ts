import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { cleanupOldUsageLogs, compactErrorList } from '@/lib/usageLogs';

export const dynamic = 'force-dynamic';

type Profile = {
  id: string;
  email: string | null;
  full_name: string | null;
  role: string;
  status: string;
  api_group_id?: string | null;
  image_base_url?: string | null;
  image_api_key?: string | null;
  image_default_model?: string | null;
  image_models?: string | null;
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
  size: string;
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
// 【并发与重试 · 全局配置】可通过环境变量覆盖（改完无需改前端）
// ===================================================================
function envInt(name: string, def: number, min: number, max: number) {
  const v = parseInt(process.env[name] || '', 10);
  if (!Number.isFinite(v)) return def;
  return Math.min(max, Math.max(min, v));
}

// 单个 /api/generate 请求内部，最多同时铺开多少个出图任务（仅控制本次请求的扇出）。
// 真正打到上游的并发由下面的「全局闸门」统一限制，这里给个合理值即可。
const GEN_CONCURRENCY = envInt('GEN_CONCURRENCY', 3, 1, 16);

// 【关键】全局并发闸门：整个进程在同一时刻、真正在飞向上游（云雾）的请求总数上限。
// 不管前端开几个板块、几个员工同时点、一次多少段指令，都被这个数字统一节流。
// 502 的根因就是瞬时并发溢出，这里默认压到 2 保成功率；上游稳了再逐步上调。
const UPSTREAM_MAX_CONCURRENCY = envInt('UPSTREAM_MAX_CONCURRENCY', 2, 1, 16);

// 单个上游请求的最大重试次数（不含首次）。502/503/504/429/超时/网络错误都会重试。
const UPSTREAM_MAX_RETRIES = envInt('UPSTREAM_MAX_RETRIES', 5, 0, 10);

// 单个上游请求的超时时间（毫秒）。出图较慢，默认 180s。
const UPSTREAM_TIMEOUT_MS = envInt('UPSTREAM_TIMEOUT_MS', 180000, 30000, 600000);

// ---- 进程级信号量（用 globalThis 防止 Next.js 热更新时被重复实例化）----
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
    if (next) {
      // 直接把名额转交给排队者，active 维持不变
      next();
    } else {
      this.active = Math.max(0, this.active - 1);
    }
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

const __g = globalThis as unknown as { __sanheUpstreamLimiter?: Semaphore };
const upstreamLimiter: Semaphore =
  __g.__sanheUpstreamLimiter || (__g.__sanheUpstreamLimiter = new Semaphore(UPSTREAM_MAX_CONCURRENCY));

// 可重试的 HTTP 状态码：网关/上游瞬时故障，几乎都能靠重试恢复。
const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);

// 指数退避 + 随机抖动；尊重服务端 Retry-After 头。抖动用于打散「惊群」式同步重试。
function computeBackoff(attempt: number, retryAfter: string | null): number {
  const ra = retryAfter ? parseInt(retryAfter, 10) : NaN;
  if (Number.isFinite(ra) && ra > 0) {
    return Math.min(ra * 1000, 60000) + Math.floor(Math.random() * 500);
  }
  const base = 1500 * Math.pow(2, attempt); // 1.5s, 3s, 6s, 12s, 24s...
  return Math.min(base, 20000) + Math.floor(Math.random() * 1000);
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

// 容错读员工 Key 字段（未跑 SQL 迁移时返回空对象）
async function readEmployeeKeys(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  userId: string
): Promise<Partial<Profile>> {
  try {
    const { data, error } = await supabaseAdmin
      .from('profiles')
      .select(
        'image_base_url,image_api_key,image_default_model,image_models,vision_base_url,vision_api_key,vision_default_model,vision_models'
      )
      .eq('id', userId)
      .maybeSingle();
    if (error || !data) return {};
    return data as Partial<Profile>;
  } catch {
    return {};
  }
}

async function getCurrentUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) throw new Error('请重新登录后再操作');

  const supabaseAdmin = createAdminClient();

  const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !user) throw new Error(userError?.message || '登录已过期，请重新登录');

  // 第一步：只读基础字段（绝对存在的列）
  const { data: baseProfile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,email,full_name,role,status,api_group_id')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw new Error(`读取账号资料失败：${profileError.message}`);
  if (!baseProfile) throw new Error(`员工档案不存在：${user.email}`);
  if (baseProfile.status !== 'active') throw new Error('账号已被禁用，请联系管理员');

  // 第二步：容错读员工独立 Key（未跑迁移时为空）
  const keyData = await readEmployeeKeys(supabaseAdmin, user.id);
  const profile: Profile = { ...baseProfile, ...keyData };

  return { user, profile, supabaseAdmin };
}

async function getApiConfig(
  supabaseAdmin: ReturnType<typeof createAdminClient>,
  profile: Profile,
  id: 'image' | 'vision'
): Promise<ApiConfig> {
  const envPrefix = id === 'image' ? 'IMAGE' : 'VISION';

  // ① 员工个人 Key
  const userApiKey = id === 'image' ? profile.image_api_key : profile.vision_api_key;
  const userBaseUrl = id === 'image' ? profile.image_base_url : profile.vision_base_url;
  const userDefaultModel = id === 'image' ? profile.image_default_model : profile.vision_default_model;
  const userModels = id === 'image' ? profile.image_models : profile.vision_models;

  if (userApiKey && userBaseUrl) {
    return {
      baseUrl: userBaseUrl,
      apiKey: userApiKey,
      defaultModel: userDefaultModel || (id === 'image' ? 'gpt-image-2-all' : 'gemini-3.1-pro-preview'),
      models: userModels || userDefaultModel || '',
      size: '1024x1024',
      groupId: null,
      groupName: `员工 ${profile.email || ''} 个人 Key`,
      source: 'user',
    };
  }

  // ② 接口分组
  try {
    let group: any = null;

    if (profile.api_group_id) {
      const { data } = await supabaseAdmin.from('api_groups').select('*').eq('id', profile.api_group_id).maybeSingle();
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

    if (group && group.status !== 'disabled') {
      if (id === 'image' && group.image_api_key) {
        return {
          baseUrl: group.image_base_url || getEnv(`${envPrefix}_API_BASE_URL`),
          apiKey: group.image_api_key,
          defaultModel: group.image_default_model || 'gpt-image-2-all',
          models: group.image_models || group.image_default_model || '',
          size: group.image_size || '1024x1024',
          groupId: group.id,
          groupName: group.name,
          source: 'group',
        };
      }
      if (id === 'vision' && group.vision_api_key) {
        return {
          baseUrl: group.vision_base_url || getEnv(`${envPrefix}_API_BASE_URL`),
          apiKey: group.vision_api_key,
          defaultModel: group.vision_default_model || 'gemini-3.1-pro-preview',
          models: group.vision_models || group.vision_default_model || '',
          size: group.image_size || '1024x1024',
          groupId: group.id,
          groupName: group.name,
          source: 'group',
        };
      }
    }
  } catch {}

  // ③ .env 兜底
  return {
    baseUrl: getEnv(`${envPrefix}_API_BASE_URL`),
    apiKey: getEnv(`${envPrefix}_API_KEY`),
    defaultModel: getEnv(`${envPrefix}_MODEL`) || (id === 'image' ? 'gpt-image-2-all' : 'gemini-3.1-pro-preview'),
    models: getEnv(`${envPrefix}_MODELS`) || getEnv(`${envPrefix}_MODEL`) || '',
    size: getEnv('IMAGE_SIZE') || '1024x1024',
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
      throw new Error(`API 响应超时（${Math.round(timeoutMs / 1000)} 秒）。可能是服务商繁忙，请稍后重试。`);
    }
    throw new Error(`网络请求失败：${err?.message || String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

async function fetchWithRetry(
  url: string,
  options: RequestInit,
  timeoutMs = UPSTREAM_TIMEOUT_MS,
  maxRetries = UPSTREAM_MAX_RETRIES
) {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      const res = await fetchWithTimeout(url, options, timeoutMs);
      // 网关/上游瞬时故障（502/503/504/429 等）：退避后重试，带随机抖动避免惊群。
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
        const wait = computeBackoff(attempt, res.headers.get('retry-after'));
        await sleep(wait);
        continue;
      }
      return { res, attempts: attempt + 1 };
    } catch (err: any) {
      // 超时 / 网络中断也属于可重试范畴。
      lastError = err;
      if (attempt < maxRetries) {
        await sleep(computeBackoff(attempt, null));
        continue;
      }
    }
  }
  throw lastError || new Error('请求失败');
}

function dataUrlToFile(dataUrl: string, filename = 'reference.png') {
  const [meta, base64] = dataUrl.split(',');
  if (!base64) throw new Error('图片 Base64 格式不正确');
  const mimeMatch = meta.match(/data:(.*?);base64/);
  const mime = mimeMatch?.[1] || 'image/png';
  const binary = Buffer.from(base64, 'base64');
  return new File([binary], filename, { type: mime });
}

function normalizeImages(apiJson: any) {
  const images: Array<{ url: string; label: string; revised_prompt?: string }> = [];
  if (Array.isArray(apiJson?.data)) {
    apiJson.data.forEach((item: any, index: number) => {
      const url = item?.url || item?.image_url || item?.result_url || item?.output_url ||
        (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : '');
      if (url) images.push({ url, label: item?.revised_prompt || `生成结果 ${index + 1}`, revised_prompt: item?.revised_prompt });
    });
  }
  if (Array.isArray(apiJson?.images)) {
    apiJson.images.forEach((item: any, index: number) => {
      if (typeof item === 'string') { images.push({ url: item, label: `生成结果 ${index + 1}` }); return; }
      const url = item?.url || item?.image_url || item?.result_url || item?.output_url ||
        (item?.b64_json ? `data:image/png;base64,${item.b64_json}` : '');
      if (url) images.push({ url, label: item?.label || item?.revised_prompt || `生成结果 ${index + 1}`, revised_prompt: item?.revised_prompt });
    });
  }
  const singleUrl = apiJson?.url || apiJson?.image_url || apiJson?.result_url || apiJson?.output_url;
  if (singleUrl) images.push({ url: singleUrl, label: apiJson?.message || '生成结果' });
  return images;
}

function buildEnhancedPrompt(rawPrompt: string, negativePrompt: string, hasReference: boolean) {
  const sections: string[] = [];
  if (hasReference) {
    sections.push(
      '【硬性约束】严格保留输入参考图中产品主体的形状、结构、颜色、材质、品牌标识与比例。',
      '仅允许优化背景、构图、光照、卖点表达、装饰元素。禁止替换主体、禁止重新生成主体、禁止添加无关物体或人物。'
    );
  } else {
    sections.push('【画面要求】请严格按照下方描述生成图片，主体清晰、构图专业、适合 Walmart US 电商商品图标准。');
  }
  sections.push('', '【正向描述】', rawPrompt.trim() || '生成一张适合 Walmart US 商品详情页的专业电商图片。');
  const cleanedNeg = (negativePrompt || '').trim();
  if (cleanedNeg) {
    sections.push('', '【禁止出现】', cleanedNeg);
  } else {
    sections.push('', '【禁止出现】品牌 Logo、水印、文字、人脸、模特、版权角色、动漫卡通风格、低分辨率、模糊、扭曲变形、与主体无关的人物。');
  }
  return sections.join('\n');
}

// ===================================================================
// 【按模型分流端点】OpenAI 系图片模型走 /images/*；
// gemini 这类「聊天式」图片模型走 /chat/completions（多模态输入，图片在回复里）。
// 可用环境变量 CHAT_IMAGE_MODELS 追加指定哪些模型名走聊天端点（逗号分隔）。
// ===================================================================
function isChatImageModel(model: string): boolean {
  const m = String(model || '').toLowerCase();
  const envList = getEnv('CHAT_IMAGE_MODELS')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  if (envList.includes(m)) return true;
  // gemini 的图片生成模型（如 gemini-3-pro-image-preview）走聊天端点
  if (m.includes('gemini') && m.includes('image')) return true;
  return false;
}

// 从一段文本里抠出图片地址：markdown 图片、data URL、或裸的图片直链
function extractUrlsFromText(text: string): string[] {
  const urls: string[] = [];
  if (!text) return urls;
  for (const m of text.matchAll(/!\[[^\]]*\]\((.*?)\)/g)) if (m[1]) urls.push(m[1].trim());
  for (const m of text.matchAll(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g)) urls.push(m[0]);
  if (!urls.length) {
    for (const m of text.matchAll(/https?:\/\/[^\s)"']+\.(?:png|jpe?g|webp|gif)(?:\?[^\s)"']*)?/gi)) urls.push(m[0]);
  }
  return urls;
}

// 从「聊天式」返回里把生成的图片解析出来，尽量覆盖各网关的多种返回形态
function extractImagesFromChat(apiJson: any) {
  const images: Array<{ url: string; label: string; revised_prompt?: string }> = [];
  const push = (url: string, label?: string) => {
    if (url) images.push({ url, label: label || '生成结果' });
  };

  const msg = apiJson?.choices?.[0]?.message;
  if (msg) {
    // a) message.images: [{url}] / [{image_url:{url}}] / ["..."] / [{b64_json}]
    if (Array.isArray(msg.images)) {
      msg.images.forEach((it: any, i: number) => {
        if (typeof it === 'string') return push(it, `生成结果 ${i + 1}`);
        push(it?.url || it?.image_url?.url || (it?.b64_json ? `data:image/png;base64,${it.b64_json}` : ''), `生成结果 ${i + 1}`);
      });
    }
    // b) message.content 为数组（多模态分段）
    if (Array.isArray(msg.content)) {
      msg.content.forEach((part: any, i: number) => {
        if (!part) return;
        const inline = part?.inline_data || part?.inlineData;
        const url =
          part?.image_url?.url ||
          part?.url ||
          (part?.b64_json ? `data:image/png;base64,${part.b64_json}` : '') ||
          (inline?.data ? `data:${inline.mime_type || inline.mimeType || 'image/png'};base64,${inline.data}` : '');
        if (url) push(url, `生成结果 ${i + 1}`);
      });
    }
    // c) message.content 为字符串：里面可能是 markdown 图 / data url / 直链
    if (typeof msg.content === 'string') {
      extractUrlsFromText(msg.content).forEach((u, i) => push(u, `生成结果 ${i + 1}`));
    }
  }

  // d) Gemini 原生 candidates.parts[].inline_data
  const parts = apiJson?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) {
    parts.forEach((p: any, i: number) => {
      const inline = p?.inline_data || p?.inlineData;
      if (inline?.data) push(`data:${inline.mime_type || inline.mimeType || 'image/png'};base64,${inline.data}`, `生成结果 ${i + 1}`);
      if (typeof p?.text === 'string') extractUrlsFromText(p.text).forEach((u) => push(u, `生成结果 ${i + 1}`));
    });
  }

  // e) 兜底：万一网关把图放成了 images API 的形态
  if (Array.isArray(apiJson?.data)) {
    apiJson.data.forEach((it: any, i: number) =>
      push(it?.url || it?.image_url || (it?.b64_json ? `data:image/png;base64,${it.b64_json}` : ''), `生成结果 ${i + 1}`)
    );
  }
  push(apiJson?.url || apiJson?.image_url || apiJson?.result_url, '生成结果');

  // 去重
  const seen = new Set<string>();
  return images.filter((x) => x.url && !seen.has(x.url) && (seen.add(x.url), true));
}

// 聊天式出图：把提示词 + 参考图作为多模态输入发给 /chat/completions，再从回复里取图。
async function callChatImageApi(params: { prompt: string; model: string; references: string[]; config: ApiConfig }) {
  const { baseUrl, apiKey } = params.config;
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  return upstreamLimiter.run(async () => {
    const content: any[] = [{ type: 'text', text: params.prompt }];
    params.references.forEach((ref) => {
      if (ref) content.push({ type: 'image_url', image_url: { url: ref } });
    });

    const payload: any = {
      model: params.model,
      messages: [{ role: 'user', content }],
      // 提示支持图片输出的聊天模型「我要图」；若某网关不认此字段可在此删除。
      modalities: ['text', 'image'],
    };

    const url = joinUrl(baseUrl, '/chat/completions');
    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图片接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = extractImagesFromChat(json);
    if (!images.length) throw new Error(`接口已返回但没识别到图片（聊天端点）：${JSON.stringify(json).slice(0, 300)}`);
    return { images, attempts };
  });
}

async function callImageGenerationApi(params: { prompt: string; model: string; imageCount: number; config: ApiConfig }) {
  // gemini 等聊天式图片模型：改走 /chat/completions
  if (isChatImageModel(params.model)) {
    return callChatImageApi({ prompt: params.prompt, model: params.model, references: [], config: params.config });
  }
  const { baseUrl, apiKey } = params.config;
  const imageSize = params.config.size || '1024x1024';
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  // 先抢全局并发名额，再发起请求 —— 进程内同时在飞的上游请求被严格限制，从根上避免 502。
  return upstreamLimiter.run(async () => {
    const url = joinUrl(baseUrl, '/images/generations');
    const payload = { model: params.model, prompt: params.prompt, n: params.imageCount, size: imageSize };

    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    });

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图片接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = normalizeImages(json);
    if (!images.length) throw new Error(`接口已返回但没识别到图片：${JSON.stringify(json).slice(0, 300)}`);
    return { images, attempts };
  });
}

async function callImageEditApi(params: { prompt: string; model: string; references: string[]; config: ApiConfig }) {
  // gemini 等聊天式图片模型：改走 /chat/completions，把参考图作为多模态输入
  if (isChatImageModel(params.model)) {
    return callChatImageApi({ prompt: params.prompt, model: params.model, references: params.references, config: params.config });
  }
  const { baseUrl, apiKey } = params.config;
  const imageSize = params.config.size || '1024x1024';
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  // 先抢全局并发名额，再解码 base64 / 构建 FormData / 发请求。
  // 这样同一时刻只有 N 张图在解码大体积 base64，既限并发又避免内存峰值。
  return upstreamLimiter.run(async () => {
    const formData = new FormData();
    formData.append('model', params.model);
    formData.append('prompt', params.prompt);
    formData.append('size', imageSize);
    formData.append('n', '1');

    params.references.forEach((ref, idx) => {
      if (ref) formData.append('image', dataUrlToFile(ref, `reference_${idx + 1}.png`));
    });

    const url = joinUrl(baseUrl, '/images/edits');
    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
    });

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图生图接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = normalizeImages(json);
    if (!images.length) throw new Error(`接口已返回但没识别到图片：${JSON.stringify(json).slice(0, 300)}`);
    return { images, attempts };
  });
}

async function runWithConcurrency<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (true) {
      const myIndex = cursor++;
      if (myIndex >= items.length) return;
      results[myIndex] = await worker(items[myIndex], myIndex);
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, () => next());
  await Promise.all(workers);
  return results;
}

function deriveRequestedImageSize(rawSize: string, ratio: string) {
  const base = String(rawSize || '1024x1024').trim();
  const cleanRatio = String(ratio || '1:1').trim();
  const sizeMap: Record<string, Record<string, string>> = {
    '1024x1024': { '1:1': '1024x1024', '3:4': '880x1168', '4:3': '1168x880', '9:16': '768x1365', '16:9': '1365x768' },
    '1536x1536': { '1:1': '1536x1536', '3:4': '1320x1752', '4:3': '1752x1320', '9:16': '1152x2048', '16:9': '2048x1152' },
    '2048x2048': { '1:1': '2048x2048', '3:4': '1760x2336', '4:3': '2336x1760', '9:16': '1536x2730', '16:9': '2730x1536' },
  };
  return sizeMap[base]?.[cleanRatio] || base;
}

export async function POST(req: NextRequest) {
  try {
    const { user, profile, supabaseAdmin } = await getCurrentUser(req);
    await cleanupOldUsageLogs(supabaseAdmin);
    const body = await req.json().catch(() => ({}));

    const imageConfig = await getApiConfig(supabaseAdmin, profile, 'image');
    const imageRatio = String(body.imageRatio || '1:1');
    const requestedImageSize = deriveRequestedImageSize(String(body.imageSize || imageConfig.size || '1024x1024'), imageRatio);
    const runImageConfig = { ...imageConfig, size: requestedImageSize };

    const module = String(body.module || body.mode || 'image_to_image');
    const model = String(body.model || imageConfig.defaultModel || 'gpt-image-2-all');
    const rawPrompt = String(body.prompt || '').trim();
    const negativePrompt = String(body.negativePrompt || '').trim();

    let imageCount = Number(body.imageCount || body.count || 1);
    if (!Number.isFinite(imageCount) || imageCount < 1) imageCount = 1;
    if (imageCount > 10) imageCount = 10;

    const references: string[] = Array.isArray(body.references) ? body.references.filter(Boolean) : [];
    const editTargets: string[] = Array.isArray(body.editTargets) ? body.editTargets.filter(Boolean) : [];
    const editGuides: string[] = Array.isArray(body.editGuides) ? body.editGuides.filter(Boolean) : [];
    const batchSlots: any[] = Array.isArray(body.batchSlots) ? body.batchSlots : [];

    const isMockMode = getEnv('AI_MOCK_MODE') !== 'false';

    if (isMockMode) {
      let mockCount = imageCount;
      if (module === 'batch') mockCount = batchSlots.length || imageCount;
      if (module === 'edit') mockCount = editTargets.length || 1;

      const images = Array.from({ length: mockCount }).map((_, index) => ({
        url: `https://placehold.co/1024x1024/0a0a0c/fb923c.png?text=SANHE+MOCK+${index + 1}`,
        label: `MOCK 生成 ${index + 1}`,
        revised_prompt: rawPrompt,
      }));

      await supabaseAdmin.from('usage_logs').insert({
        user_id: profile.id,
        email: profile.email || user.email,
        action: module,
        model,
        image_count: images.length,
        prompt: null,
        result_url: null,
        api_group_id: imageConfig.groupId || null,
        api_group_name: imageConfig.groupName || null,
        metadata: { mock: true, imageRatio, imageSize: requestedImageSize, keySource: imageConfig.source },
      });

      return NextResponse.json({
        ok: true, mock: true, images,
        image_url: images[0]?.url || null,
        result_url: images[0]?.url || null,
        keySource: imageConfig.source,
        keySourceName: imageConfig.groupName,
      });
    }

    let images: Array<{ url: string; label: string; revised_prompt?: string }> = [];
    const errors: string[] = [];
    let totalAttempts = 0;

    if (module === 'batch' && batchSlots.length) {
      // 批量定向：每图位独立
      const slotResults = await runWithConcurrency(batchSlots, GEN_CONCURRENCY, async (slot) => {
        const slotRefs: string[] = slot.reference ? [slot.reference] : [];
        const enhancedPrompt = buildEnhancedPrompt(slot.prompt || rawPrompt, negativePrompt, slotRefs.length > 0);
        try {
          const result = slotRefs.length
            ? await callImageEditApi({ prompt: enhancedPrompt, model, references: slotRefs, config: runImageConfig })
            : await callImageGenerationApi({ prompt: enhancedPrompt, model, imageCount: 1, config: runImageConfig });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: slot.name ? `${slot.name}：${img.label}` : img.label }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`${slot.name || '图位'}：${msg}`);
          return [{ url: '', label: `${slot.name || '图位'}：生成失败 - ${msg}` }];
        }
      });
      slotResults.forEach((arr) => images.push(...arr));
    } else if (module === 'edit') {
      // === 局部修改：editTargets 按顺序 1-1 修改 ===
      if (editTargets.length === 0) {
        throw new Error('请先在"待修改图片"区域上传至少 1 张图片。每张待修改图会按顺序独立修改为 1 张新图。');
      }

      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, true);

      const tasks = editTargets.map((target, idx) => ({ target, idx }));
      const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async ({ target, idx }) => {
        try {
          const refs = [target, ...editGuides];
          const result = await callImageEditApi({ prompt: enhancedPrompt, model, references: refs, config: runImageConfig });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: `局部修改 ${idx + 1}/${editTargets.length}：${img.label}` }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`待修改图 ${idx + 1}：${msg}`);
          return [{ url: '', label: `待修改图 ${idx + 1}：生成失败 - ${msg}` }];
        }
      });
      taskResults.forEach((arr) => images.push(...arr));
    } else if (module === 'cross_border') {
      // === 跨境模仿出图：把主图 + 指定参考图作为「多参考」一起传给模型，生成 imageCount 张 ===
      // 这样产品主体来自主图、模仿目标来自指定参考图，比只用单张参考更贴合需求。
      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, references.length > 0);
      const tasks = Array.from({ length: imageCount });
      const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async (_, idx) => {
        try {
          const result = references.length
            ? await callImageEditApi({ prompt: enhancedPrompt, model, references, config: runImageConfig })
            : await callImageGenerationApi({ prompt: enhancedPrompt, model, imageCount: 1, config: runImageConfig });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: `跨境出图 ${idx + 1}/${imageCount}：${img.label}` }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`第 ${idx + 1} 张：${msg}`);
          return [{ url: '', label: `第 ${idx + 1} 张：生成失败 - ${msg}` }];
        }
      });
      taskResults.forEach((arr) => images.push(...arr));
    } else {
      // === 图生图：references 按顺序 1-1 对应 ===
      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, references.length > 0);

      if (references.length === 0) {
        // 纯文生图
        const tasks = Array.from({ length: imageCount });
        const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async (_, idx) => {
          try {
            const result = await callImageGenerationApi({ prompt: enhancedPrompt, model, imageCount: 1, config: runImageConfig });
            totalAttempts += result.attempts;
            return result.images.map((img) => ({ ...img, label: `生成 ${idx + 1}/${imageCount}：${img.label}` }));
          } catch (err: any) {
            const msg = err?.message || String(err);
            errors.push(`第 ${idx + 1} 张：${msg}`);
            return [{ url: '', label: `第 ${idx + 1} 张：生成失败 - ${msg}` }];
          }
        });
        taskResults.forEach((arr) => images.push(...arr));
      } else {
        // 有参考图：第 i 张生成图用 references[i % references.length] 作为参考
        const tasks = Array.from({ length: imageCount }).map((_, idx) => ({
          ref: references[idx % references.length],
          refIndex: idx % references.length,
          idx,
        }));

        const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async ({ ref, refIndex, idx }) => {
          try {
            const result = await callImageEditApi({
              prompt: enhancedPrompt,
              model,
              references: [ref],
              config: runImageConfig,
            });
            totalAttempts += result.attempts;
            return result.images.map((img) => ({
              ...img,
              label: `第 ${idx + 1}/${imageCount} 张（参考图 ${refIndex + 1}）：${img.label}`,
            }));
          } catch (err: any) {
            const msg = err?.message || String(err);
            errors.push(`第 ${idx + 1} 张（参考图 ${refIndex + 1}）：${msg}`);
            return [{ url: '', label: `第 ${idx + 1} 张（参考图 ${refIndex + 1}）：生成失败 - ${msg}` }];
          }
        });
        taskResults.forEach((arr) => images.push(...arr));
      }
    }

    const successImages = images.filter((img) => img.url);

    await supabaseAdmin.from('usage_logs').insert({
      user_id: profile.id,
      email: profile.email || user.email,
      action: module,
      model,
      image_count: successImages.length,
      prompt: null,
      result_url: null,
      api_group_id: imageConfig.groupId || null,
      api_group_name: imageConfig.groupName || null,
      attempt_count: totalAttempts || 1,
      metadata: {
        mock: false,
        module,
        imageRatio,
        imageSize: requestedImageSize,
        keySource: imageConfig.source,
        keySourceName: imageConfig.groupName,
        errors: compactErrorList(errors),
        attempts: totalAttempts,
        referenceCount: references.length,
        editTargetCount: editTargets.length,
        editGuideCount: editGuides.length,
        templateId: body.templateId || null,
        templateName: body.templateName || null,
      },
    });

    return NextResponse.json({
      ok: true, mock: false, images,
      image_url: successImages[0]?.url || null,
      result_url: successImages[0]?.url || null,
      errors: errors.length ? errors : undefined,
      keySource: imageConfig.source,
      keySourceName: imageConfig.groupName,
    });
  } catch (err: any) {
    const errorMsg = err?.message || String(err);
    // === 详细日志，打印到 cmd 控制台便于排查 ===
    console.error('========== /api/generate 失败 ==========');
    console.error('错误信息:', errorMsg);
    console.error('错误堆栈:', err?.stack);
    console.error('========================================');
    return NextResponse.json({
      error: errorMsg,
      stack: process.env.NODE_ENV !== 'production' ? err?.stack : undefined,
    }, { status: 400 });
  }
}
