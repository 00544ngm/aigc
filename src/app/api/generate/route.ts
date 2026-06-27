import { NextRequest, NextResponse } from 'next/server';
import { randomUUID } from 'node:crypto';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createServerClient } from '@/lib/serverClient';
import { cleanupOldUsageLogs } from '@/lib/usageLogs';
import { normalizeImageResults, summarizeImageResponseError } from '@/lib/imageResponses';
import { getEditImageFieldName, resolveImageModelForProvider } from '@/lib/imageApiPayload';
import { deriveRequestedImageSize } from '@/lib/imageSize';
import {
  buildOpenAiProvider,
  getGeminiProviderFromEnv,
  pickModelForProvider,
  resolveActiveProvider,
  type ImageProvider,
} from '@/lib/imageProviders';
import {
  buildGeminiGenerateContentBody,
  geminiAuthHeaders,
  geminiGenerateContentUrl,
  parseGeminiImages,
  summarizeGeminiError,
} from '@/lib/geminiImage';
import { buildUsageLogPrompt, type UsagePromptEntry } from '@/lib/usageLogDetails';

export const dynamic = 'force-dynamic';

type Profile = {
  id: string;
  username: string | null;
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

type StoredImage = { src: string; label: string };
type GeneratedImageResult = {
  url: string;
  label: string;
  revised_prompt?: string;
  failed?: boolean;
  error?: string;
};

function cleanFailureMessage(value: unknown) {
  const text = String(value || '').trim();
  return text ? text.slice(0, 1000) : '';
}

function uniqueFailureMessages(values: unknown[]) {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values) {
    const message = cleanFailureMessage(value);
    if (!message || seen.has(message)) continue;
    seen.add(message);
    result.push(message);
  }
  return result;
}

function getGeneratedImagesDir() {
  const configured = getEnv('GENERATED_IMAGES_DIR') || './generated-images';
  return path.isAbsolute(configured) ? configured : path.resolve(/* turbopackIgnore: true */ process.cwd(), configured);
}

function mimeToExt(mime: string) {
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  return 'jpg';
}

function localDateKey(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function parseDataImage(value: string) {
  const match = value.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
  if (!match) return null;
  return { mime: match[1], buffer: Buffer.from(match[2], 'base64') };
}

async function cleanupOldGeneratedImageDirs() {
  const root = getGeneratedImagesDir();
  const retentionDays = envInt('GENERATED_IMAGES_RETENTION_DAYS', 7, 1, 365);
  const cutoff = Date.now() - retentionDays * 24 * 60 * 60 * 1000;
  try {
    const entries = await readdir(root, { withFileTypes: true });
    await Promise.all(
      entries
        .filter((entry) => entry.isDirectory() && /^\d{4}-\d{2}-\d{2}$/.test(entry.name))
        .filter((entry) => new Date(`${entry.name}T00:00:00`).getTime() < cutoff)
        .map((entry) => rm(path.join(root, entry.name), { recursive: true, force: true }))
    );
  } catch {}
}

async function persistGeneratedImages(
  images: Array<{ url: string; label: string; revised_prompt?: string }>
): Promise<StoredImage[]> {
  const today = localDateKey();
  const root = getGeneratedImagesDir();
  const dayDir = path.join(root, today);
  const stored: StoredImage[] = [];

  await cleanupOldGeneratedImageDirs();

  for (const image of images) {
    if (!image.url) continue;
    const label = image.label || '生成图';
    if (/^https?:\/\//i.test(image.url)) {
      stored.push({ src: image.url, label });
      continue;
    }

    const parsed = parseDataImage(image.url);
    if (!parsed) continue;

    try {
      await mkdir(dayDir, { recursive: true });
      const filename = `${randomUUID()}.${mimeToExt(parsed.mime)}`;
      const absolutePath = path.join(dayDir, filename);
      await writeFile(absolutePath, parsed.buffer);
      const relative = `${today}/${filename}`;
      stored.push({ src: `/api/admin/generated-image?file=${encodeURIComponent(relative)}`, label });
    } catch (error) {
      console.warn('[generate] 保存生成图片失败：', error);
    }
  }

  return stored;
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

// 【关键·防 502】单个 /api/generate 请求的「总时间预算」。必须 < 反向代理(nginx/Cloudflare/IIS)
// 的读超时（常见 60s），这样请求一定会在网关掐断之前自己先体面返回 JSON，而不是被网关变成裸 502。
// 默认 55s。若你把 nginx proxy_read_timeout 调大到比如 300s，这里也可同步调大。
const REQUEST_BUDGET_MS = envInt('REQUEST_BUDGET_MS', 55000, 15000, 300000);

// ---- 进程级信号量（用 globalThis 防止 Next.js 热更新时被重复实例化）----
// 【带排队超时的有界信号量】抢不到名额时排队等待；若等到 deadline 仍没轮到，立刻失败返回，
// 绝不让请求在队列里无限期挂着 —— 长时间排队正是请求拖过网关超时、最终变成 502 的元凶之一。
type SemWaiter = { done: boolean; timer: ReturnType<typeof setTimeout> | null; resolve: (got: boolean) => void };
class Semaphore {
  private max: number;
  private active = 0;
  private queue: SemWaiter[] = [];
  constructor(max: number) {
    this.max = Math.max(1, max);
  }
  // 抢名额：抢到返回 true；传了 deadlineMs 且等到该时刻仍没轮到，则返回 false（不占名额）。
  private acquire(deadlineMs?: number): Promise<boolean> {
    if (this.active < this.max) {
      this.active++;
      return Promise.resolve(true);
    }
    return new Promise<boolean>((resolve) => {
      const entry: SemWaiter = { done: false, timer: null, resolve: () => {} };
      // 被 release 唤醒：占用名额并返回 true（active 在这里 +1，与 release 的 -1 抵消，相当于名额转交）。
      entry.resolve = () => {
        if (entry.done) return;
        entry.done = true;
        if (entry.timer) clearTimeout(entry.timer);
        this.active++;
        resolve(true);
      };
      if (deadlineMs && deadlineMs > 0) {
        const wait = Math.max(0, deadlineMs - Date.now());
        entry.timer = setTimeout(() => {
          if (entry.done) return;
          entry.done = true;
          const i = this.queue.indexOf(entry);
          if (i >= 0) this.queue.splice(i, 1);
          resolve(false); // 排队超时：不占名额，让调用方快速失败
        }, wait);
      }
      this.queue.push(entry);
    });
  }
  private release() {
    this.active = Math.max(0, this.active - 1);
    // 把名额交给下一个仍在等待（未超时）的排队者。
    while (this.queue.length) {
      const next = this.queue.shift()!;
      if (!next.done) {
        next.resolve(true);
        return;
      }
    }
  }
  async run<T>(fn: () => Promise<T>, deadlineMs?: number): Promise<T> {
    const got = await this.acquire(deadlineMs);
    if (!got) {
      throw new Error('系统繁忙：排队等待已超时，请稍后重试（当前出图并发已满）。');
    }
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
  return createServerClient();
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
    .select('id,username,full_name,role,status,api_group_id')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw new Error(`读取账号资料失败：${profileError.message}`);
  if (!baseProfile) throw new Error(`员工档案不存在：${user.username}`);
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
      groupName: `员工 ${profile.username || ''} 个人 Key`,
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

// 【带总预算 deadline 的重试】每次尝试的超时被压在「剩余预算」之内；任何一次退避后若会越过
// deadline，就立刻停手。这样整个请求绝不会拖过网关超时 —— 把「自残式长重试」从根上掐掉。
async function fetchWithRetry(
  url: string,
  options: RequestInit,
  deadline: number,
  maxRetries = UPSTREAM_MAX_RETRIES
) {
  let lastError: any = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) {
      throw lastError || new Error('处理超时：已接近网关超时上限，已停止重试，请稍后再试。');
    }
    // 单次尝试超时 = min(单请求上限, 剩余预算)，并保底 3s 避免无意义的瞬时失败。
    const attemptTimeout = Math.max(3000, Math.min(UPSTREAM_TIMEOUT_MS, remaining));
    try {
      const res = await fetchWithTimeout(url, options, attemptTimeout);
      // 网关/上游瞬时故障（502/503/504/429 等）：退避后重试，带随机抖动避免惊群。
      if (RETRYABLE_STATUS.has(res.status) && attempt < maxRetries) {
        const wait = computeBackoff(attempt, res.headers.get('retry-after'));
        // 退避会越过预算：不再等，直接把这次响应交给上层按状态码报错。
        if (Date.now() + wait >= deadline) {
          return { res, attempts: attempt + 1 };
        }
        await sleep(wait);
        continue;
      }
      return { res, attempts: attempt + 1 };
    } catch (err: any) {
      // 超时 / 网络中断也属于可重试范畴。
      lastError = err;
      if (attempt < maxRetries) {
        const wait = computeBackoff(attempt, null);
        if (Date.now() + wait >= deadline) break;
        await sleep(wait);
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

function normalizeUpstreamImages(apiJson: any) {
  return normalizeImageResults(apiJson);
}

function describeMissingImage(apiJson: any, scope = '') {
  const detail = summarizeImageResponseError(apiJson) || JSON.stringify(apiJson).slice(0, 300);
  return `接口已返回，但没有识别到图片${scope ? `（${scope}）` : ''}：${detail}`;
}

// 聊天式出图：把提示词 + 参考图作为多模态输入发给 /chat/completions，再从回复里取图。
async function callChatImageApi(params: { prompt: string; model: string; references: string[]; config: ApiConfig; deadline: number }) {
  const { baseUrl, apiKey } = params.config;
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  return upstreamLimiter.run(async () => {
    const content: any[] = [{ type: 'text', text: params.prompt }];
    params.references.forEach((ref) => {
      if (ref) content.push({ type: 'image_url', image_url: { url: ref } });
    });

    const payload: any = {
      model: resolveImageModelForProvider(params.model, baseUrl),
      messages: [{ role: 'user', content }],
      // 提示支持图片输出的聊天模型「我要图」；若某网关不认此字段可在此删除。
      modalities: ['text', 'image'],
    };

    const url = joinUrl(baseUrl, '/chat/completions');
    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    }, params.deadline);

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图片接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = normalizeUpstreamImages(json);
    if (!images.length) throw new Error(describeMissingImage(json, '聊天端点'));
    return { images, attempts };
  }, params.deadline);
}

async function callImageGenerationApi(params: { prompt: string; model: string; imageCount: number; config: ApiConfig; deadline: number }) {
  // gemini 等聊天式图片模型：改走 /chat/completions
  if (isChatImageModel(params.model)) {
    return callChatImageApi({ prompt: params.prompt, model: params.model, references: [], config: params.config, deadline: params.deadline });
  }
  const { baseUrl, apiKey } = params.config;
  const imageSize = params.config.size || '1024x1024';
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  // 先抢全局并发名额，再发起请求 —— 进程内同时在飞的上游请求被严格限制，从根上避免 502。
  return upstreamLimiter.run(async () => {
    const url = joinUrl(baseUrl, '/images/generations');
    const payload = {
      model: resolveImageModelForProvider(params.model, baseUrl),
      prompt: params.prompt,
      n: params.imageCount,
      size: imageSize,
    };

    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(payload),
    }, params.deadline);

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图片接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = normalizeUpstreamImages(json);
    if (!images.length) throw new Error(describeMissingImage(json));
    return { images, attempts };
  }, params.deadline);
}

async function callImageEditApi(params: { prompt: string; model: string; references: string[]; config: ApiConfig; deadline: number }) {
  // gemini 等聊天式图片模型：改走 /chat/completions，把参考图作为多模态输入
  if (isChatImageModel(params.model)) {
    return callChatImageApi({ prompt: params.prompt, model: params.model, references: params.references, config: params.config, deadline: params.deadline });
  }
  const { baseUrl, apiKey } = params.config;
  const imageSize = params.config.size || '1024x1024';
  if (!baseUrl || !apiKey) throw new Error('当前账号未配置图片 API Key。请联系管理员到「账号管理」为该账号分配 API Key。');

  // 先抢全局并发名额，再解码 base64 / 构建 FormData / 发请求。
  // 这样同一时刻只有 N 张图在解码大体积 base64，既限并发又避免内存峰值。
  return upstreamLimiter.run(async () => {
    const formData = new FormData();
    formData.append('model', resolveImageModelForProvider(params.model, baseUrl));
    formData.append('prompt', params.prompt);
    formData.append('size', imageSize);
    formData.append('n', '1');

    const imageFieldName = getEditImageFieldName(params.references.length);
    params.references.forEach((ref, idx) => {
      if (ref) formData.append(imageFieldName, dataUrlToFile(ref, `reference_${idx + 1}.png`));
    });

    const url = joinUrl(baseUrl, '/images/edits');
    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
      body: formData,
    }, params.deadline);

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(json?.error?.message || json?.message || json?.error || json?.raw || `图生图接口失败 HTTP ${res.status}（已重试 ${attempts} 次）`);
    }

    const images = normalizeUpstreamImages(json);
    if (!images.length) throw new Error(describeMissingImage(json));
    return { images, attempts };
  }, params.deadline);
}

// ===================================================================
// 【Google Gemini 原生出图】走 generativelanguage.googleapis.com 的 :generateContent。
// 与 OpenAI 系完全不同：这是多模态对话请求，图片以 base64 内联在返回里。
// 文生图 / 图生图 / 局部修改都走这一个函数（参考图作为多模态输入一并传入）。
// ===================================================================
async function callGeminiNativeImageApi(params: { prompt: string; model: string; references: string[]; config: ApiConfig; deadline: number }) {
  const { baseUrl, apiKey } = params.config;
  if (!baseUrl || !apiKey) throw new Error('Gemini 接口未配置：请在 .env.local 填写 GEMINI_API_BASE_URL 与 GEMINI_API_KEY。');

  return upstreamLimiter.run(async () => {
    const url = geminiGenerateContentUrl(baseUrl, params.model);
    const body = buildGeminiGenerateContentBody(params.prompt, params.references || []);

    const { res, attempts } = await fetchWithRetry(url, {
      method: 'POST',
      headers: geminiAuthHeaders(apiKey),
      body: JSON.stringify(body),
    }, params.deadline);

    const rawText = await res.text();
    let json: any = {};
    try { json = rawText ? JSON.parse(rawText) : {}; } catch { json = { raw: rawText }; }

    if (!res.ok) {
      throw new Error(`${summarizeGeminiError(json, res.status)}（已重试 ${attempts} 次）`);
    }

    const images = parseGeminiImages(json);
    if (!images.length) throw new Error(summarizeGeminiError(json, res.status));
    return { images, attempts };
  }, params.deadline);
}

// ===================================================================
// 【供应商统一出图入口】按当前选定的供应商(openai / gemini)选择正确的调用方式，
// 并支持「主供应商失败 → 自动切到另一家」(由 IMAGE_PROVIDER_FALLBACK 开关控制)。
// ===================================================================
type ImageCallKind = 'gen' | 'edit';

function providerToApiConfig(provider: ImageProvider, size: string): ApiConfig {
  return {
    baseUrl: provider.baseUrl,
    apiKey: provider.apiKey,
    defaultModel: provider.defaultModel,
    models: provider.models.join(','),
    size,
    groupId: null,
    groupName: provider.label,
    source: 'group',
  };
}

async function callOneProvider(kind: ImageCallKind, provider: ImageProvider, params: {
  prompt: string; requestedModel: string; references: string[]; imageCount: number; size: string; deadline: number;
}) {
  const model = pickModelForProvider(provider, params.requestedModel);
  const config = providerToApiConfig(provider, params.size);

  if (provider.style === 'gemini') {
    // Gemini 原生：出图与局部修改都走 generateContent，参考图作为多模态输入。
    return callGeminiNativeImageApi({ prompt: params.prompt, model, references: params.references, config, deadline: params.deadline });
  }

  // OpenAI 兼容：有参考图走 /images/edits（或聊天端点），纯文生图走 /images/generations。
  if (kind === 'edit' || params.references.length) {
    return callImageEditApi({ prompt: params.prompt, model, references: params.references, config, deadline: params.deadline });
  }
  return callImageGenerationApi({ prompt: params.prompt, model, imageCount: params.imageCount, config, deadline: params.deadline });
}

// 主供应商出图；失败且配置了备用供应商时，自动切换重试一次（备用图片标注 [备用:xxx]）。
async function callImageWithProviders(params: {
  kind: ImageCallKind;
  prompt: string;
  requestedModel: string;
  references: string[];
  imageCount: number;
  size: string;
  primary: ImageProvider;
  fallback: ImageProvider | null;
  deadline: number;
}) {
  try {
    return await callOneProvider(params.kind, params.primary, params);
  } catch (primaryErr: any) {
    const canFallback =
      !!params.fallback &&
      params.fallback.configured &&
      params.fallback.id !== params.primary.id &&
      Date.now() < params.deadline;
    if (!canFallback) throw primaryErr;

    const fb = params.fallback as ImageProvider;
    const result = await callOneProvider(params.kind, fb, params);
    return {
      images: result.images.map((img) => ({ ...img, label: `[备用:${fb.label}] ${img.label}` })),
      attempts: result.attempts,
    };
  }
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

export async function POST(req: NextRequest) {
  try {
    const { user, profile, supabaseAdmin } = await getCurrentUser(req);
    await cleanupOldUsageLogs(supabaseAdmin);
    const body = await req.json().catch(() => ({}));

    const imageConfig = await getApiConfig(supabaseAdmin, profile, 'image');
    const imageRatio = String(body.imageRatio || '1:1');
    const requestedImageSize = deriveRequestedImageSize(String(body.imageSize || imageConfig.size || '1024x1024'), imageRatio);

    // === 多供应商：把原有 openai 配置 + .env 里的 gemini 配置组装成「可自由选择」的列表 ===
    // requestDeadline 是本次请求的总时间预算，所有上游调用都不得越过它（防止拖过网关超时变成 502）。
    const requestDeadline = Date.now() + REQUEST_BUDGET_MS;
    const openaiProvider = buildOpenAiProvider({
      baseUrl: imageConfig.baseUrl,
      apiKey: imageConfig.apiKey,
      defaultModel: imageConfig.defaultModel,
      models: imageConfig.models,
      groupName: imageConfig.groupName,
    });
    const geminiProvider = getGeminiProviderFromEnv(getEnv);
    const providerMap: Record<string, ImageProvider> = { openai: openaiProvider, gemini: geminiProvider };
    const { active: activeProvider } = resolveActiveProvider(providerMap, body.provider);
    // 自动故障转移：默认关闭；置 IMAGE_PROVIDER_FALLBACK=true 时主供应商失败会自动切到另一家。
    // 前端自动重试时会在前几次请求传 allowProviderFallback=false，确保先重试主供应商，
    // 最后一次才允许切 Gemini 兜底，避免同一张图过早触发备用供应商。
    const fallbackAllowedByRequest = body.allowProviderFallback !== false;
    const fallbackEnabled =
      fallbackAllowedByRequest && ['1', 'true', 'yes'].includes(getEnv('IMAGE_PROVIDER_FALLBACK').trim().toLowerCase());
    const fallbackProvider: ImageProvider | null = fallbackEnabled
      ? (activeProvider.id === 'gemini' ? openaiProvider : geminiProvider)
      : null;

    const module = String(body.module || body.mode || 'image_to_image');
    const model = pickModelForProvider(activeProvider, String(body.model || activeProvider.defaultModel || 'gpt-image-2-all'));
    const rawPrompt = String(body.prompt || '').trim();
    const negativePrompt = String(body.negativePrompt || '').trim();

    let imageCount = Number(body.imageCount || body.count || 1);
    if (!Number.isFinite(imageCount) || imageCount < 1) imageCount = 1;
    if (imageCount > 10) imageCount = 10;

    const references: string[] = Array.isArray(body.references) ? body.references.filter(Boolean) : [];
    const editTargets: string[] = Array.isArray(body.editTargets) ? body.editTargets.filter(Boolean) : [];
    const editGuides: string[] = Array.isArray(body.editGuides) ? body.editGuides.filter(Boolean) : [];
    const batchSlots: any[] = Array.isArray(body.batchSlots) ? body.batchSlots : [];
    const promptEntries: UsagePromptEntry[] = [];
    const rememberPrompt = (label: string, prompt: string) => {
      if (!prompt) return;
      promptEntries.push({ label, prompt });
    };

    const mockEnv = getEnv('AI_MOCK_MODE').trim().toLowerCase();
    const isMockMode = mockEnv === 'true' || mockEnv === '1';

    if (isMockMode) {
      let mockCount = imageCount;
      if (module === 'batch') mockCount = batchSlots.length || imageCount;
      if (module === 'edit') mockCount = editTargets.length || 1;

      const images = Array.from({ length: mockCount }).map((_, index) => ({
        url: `https://placehold.co/1024x1024/0a0a0c/fb923c.png?text=SANHE+MOCK+${index + 1}`,
        label: `MOCK 生成 ${index + 1}`,
        revised_prompt: rawPrompt,
      }));
      const storedImages = await persistGeneratedImages(images);
      rememberPrompt('MOCK', buildEnhancedPrompt(rawPrompt, negativePrompt, references.length > 0 || editTargets.length > 0));
      const usagePrompt = buildUsageLogPrompt({
        module,
        rawPrompt,
        negativePrompt,
        sentPrompts: promptEntries,
        templateName: body.templateName || null,
      });

      await supabaseAdmin.from('usage_logs').insert({
        user_id: profile.id,
        username: profile.username || user.username,
        action: module,
        model,
        image_count: images.length,
        prompt: usagePrompt,
        result_url: storedImages[0]?.src || images[0]?.url || null,
        api_group_id: imageConfig.groupId || null,
        api_group_name: imageConfig.groupName || null,
        metadata: {
          mock: true,
          provider: activeProvider.id,
          imageRatio,
          imageSize: requestedImageSize,
          keySource: imageConfig.source,
          images: storedImages,
        },
      });

      return NextResponse.json({
        ok: true, mock: true, images,
        image_url: images[0]?.url || null,
        result_url: images[0]?.url || null,
        keySource: imageConfig.source,
        keySourceName: imageConfig.groupName,
      });
    }

    let images: GeneratedImageResult[] = [];
    const errors: string[] = [];
    let totalAttempts = 0;

    if (module === 'batch' && batchSlots.length) {
      // 批量定向：每图位独立
      const slotResults = await runWithConcurrency(batchSlots, GEN_CONCURRENCY, async (slot) => {
        const slotRefs: string[] = slot.reference ? [slot.reference] : [];
        const enhancedPrompt = buildEnhancedPrompt(slot.prompt || rawPrompt, negativePrompt, slotRefs.length > 0);
        rememberPrompt(slot.name || '批量图位', enhancedPrompt);
        try {
          const result = await callImageWithProviders({
            kind: slotRefs.length ? 'edit' : 'gen',
            prompt: enhancedPrompt,
            requestedModel: model,
            references: slotRefs,
            imageCount: 1,
            size: requestedImageSize,
            primary: activeProvider,
            fallback: fallbackProvider,
            deadline: requestDeadline,
          });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: slot.name ? `${slot.name}：${img.label}` : img.label }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`${slot.name || '图位'}：${msg}`);
          return [{ url: '', label: `${slot.name || '图位'}：生成失败 - ${msg}`, failed: true, error: msg }];
        }
      });
      slotResults.forEach((arr) => images.push(...arr));
    } else if (module === 'edit') {
      // === 局部修改：editTargets 按顺序 1-1 修改 ===
      if (editTargets.length === 0) {
        throw new Error('请先在"待修改图片"区域上传至少 1 张图片。每张待修改图会按顺序独立修改为 1 张新图。');
      }

      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, true);
      rememberPrompt('局部修改', enhancedPrompt);

      const tasks = editTargets.map((target, idx) => ({ target, idx }));
      const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async ({ target, idx }) => {
        try {
          const refs = [target, ...editGuides];
          const result = await callImageWithProviders({
            kind: 'edit',
            prompt: enhancedPrompt,
            requestedModel: model,
            references: refs,
            imageCount: 1,
            size: requestedImageSize,
            primary: activeProvider,
            fallback: fallbackProvider,
            deadline: requestDeadline,
          });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: `局部修改 ${idx + 1}/${editTargets.length}：${img.label}` }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`待修改图 ${idx + 1}：${msg}`);
          return [{ url: '', label: `待修改图 ${idx + 1}：生成失败 - ${msg}`, failed: true, error: msg }];
        }
      });
      taskResults.forEach((arr) => images.push(...arr));
    } else if (module === 'cross_border') {
      // === 跨境模仿出图：把主图 + 指定参考图作为「多参考」一起传给模型，生成 imageCount 张 ===
      // 这样产品主体来自主图、模仿目标来自指定参考图，比只用单张参考更贴合需求。
      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, references.length > 0);
      rememberPrompt(body.planName || body.templateName || '跨境出图', enhancedPrompt);
      const tasks = Array.from({ length: imageCount });
      const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async (_, idx) => {
        try {
          const result = await callImageWithProviders({
            kind: references.length ? 'edit' : 'gen',
            prompt: enhancedPrompt,
            requestedModel: model,
            references,
            imageCount: 1,
            size: requestedImageSize,
            primary: activeProvider,
            fallback: fallbackProvider,
            deadline: requestDeadline,
          });
          totalAttempts += result.attempts;
          return result.images.map((img) => ({ ...img, label: `跨境出图 ${idx + 1}/${imageCount}：${img.label}` }));
        } catch (err: any) {
          const msg = err?.message || String(err);
          errors.push(`第 ${idx + 1} 张：${msg}`);
          return [{ url: '', label: `第 ${idx + 1} 张：生成失败 - ${msg}`, failed: true, error: msg }];
        }
      });
      taskResults.forEach((arr) => images.push(...arr));
    } else {
      // === 图生图：references 按顺序 1-1 对应 ===
      const enhancedPrompt = buildEnhancedPrompt(rawPrompt, negativePrompt, references.length > 0);
      rememberPrompt(references.length ? '图生图' : '文生图', enhancedPrompt);

      if (references.length === 0) {
        // 纯文生图
        const tasks = Array.from({ length: imageCount });
        const taskResults = await runWithConcurrency(tasks, GEN_CONCURRENCY, async (_, idx) => {
          try {
            const result = await callImageWithProviders({
              kind: 'gen',
              prompt: enhancedPrompt,
              requestedModel: model,
              references: [],
              imageCount: 1,
              size: requestedImageSize,
              primary: activeProvider,
              fallback: fallbackProvider,
              deadline: requestDeadline,
            });
            totalAttempts += result.attempts;
            return result.images.map((img) => ({ ...img, label: `生成 ${idx + 1}/${imageCount}：${img.label}` }));
          } catch (err: any) {
            const msg = err?.message || String(err);
            errors.push(`第 ${idx + 1} 张：${msg}`);
            return [{ url: '', label: `第 ${idx + 1} 张：生成失败 - ${msg}`, failed: true, error: msg }];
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
            const result = await callImageWithProviders({
              kind: 'edit',
              prompt: enhancedPrompt,
              requestedModel: model,
              references: [ref],
              imageCount: 1,
              size: requestedImageSize,
              primary: activeProvider,
              fallback: fallbackProvider,
              deadline: requestDeadline,
            });
            totalAttempts += result.attempts;
            return result.images.map((img) => ({
              ...img,
              label: `第 ${idx + 1}/${imageCount} 张（参考图 ${refIndex + 1}）：${img.label}`,
            }));
          } catch (err: any) {
            const msg = err?.message || String(err);
            errors.push(`第 ${idx + 1} 张（参考图 ${refIndex + 1}）：${msg}`);
            return [{ url: '', label: `第 ${idx + 1} 张（参考图 ${refIndex + 1}）：生成失败 - ${msg}`, failed: true, error: msg }];
          }
        });
        taskResults.forEach((arr) => images.push(...arr));
      }
    }

    const successImages = images.filter((img) => img.url);
    const failedImages = images
      .filter((img) => !img.url)
      .map((img, index) => {
        const error = cleanFailureMessage(img.error || img.label || `第 ${index + 1} 张生成失败`);
        return { ...img, failed: true, error };
      });
    const failureMessages = uniqueFailureMessages(
      failedImages.length ? failedImages.map((img) => img.error || img.label) : errors
    );
    const responseImages = images.map((img) => {
      if (img.url) return img;
      const error = cleanFailureMessage(img.error || img.label || '生成失败，未返回图片');
      return { ...img, failed: true, error };
    });
    const storedImages = await persistGeneratedImages(successImages);
    const usagePrompt = buildUsageLogPrompt({
      module,
      rawPrompt,
      negativePrompt,
      sentPrompts: promptEntries,
      templateName: body.templateName || null,
    });

    await supabaseAdmin.from('usage_logs').insert({
      user_id: profile.id,
      username: profile.username || user.username,
      action: module,
      model,
      image_count: successImages.length,
      prompt: usagePrompt,
      result_url: storedImages[0]?.src || successImages[0]?.url || null,
      api_group_id: imageConfig.groupId || null,
      api_group_name: imageConfig.groupName || null,
      attempt_count: totalAttempts || 1,
      metadata: {
        mock: false,
        provider: activeProvider.id,
        module,
        imageRatio,
        imageSize: requestedImageSize,
        keySource: imageConfig.source,
        keySourceName: imageConfig.groupName,
        errors: failureMessages,
        failed: failedImages,
        images: storedImages,
        attempts: totalAttempts,
        referenceCount: references.length,
        editTargetCount: editTargets.length,
        editGuideCount: editGuides.length,
        templateId: body.templateId || null,
        templateName: body.templateName || null,
      },
    });

    if (successImages.length === 0) {
      const errorMessage = failureMessages[0] || '上游出图失败：未返回可用图片。';
      return NextResponse.json({
        ok: false,
        mock: false,
        error: errorMessage,
        errors: failureMessages,
        failed: failedImages,
        images: responseImages,
        image_url: null,
        result_url: null,
        keySource: imageConfig.source,
        keySourceName: imageConfig.groupName,
      }, { status: 502 });
    }

    return NextResponse.json({
      ok: true, mock: false, images: responseImages,
      image_url: successImages[0]?.url || null,
      result_url: successImages[0]?.url || null,
      errors: failureMessages.length ? failureMessages : undefined,
      failed: failedImages.length ? failedImages : undefined,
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
