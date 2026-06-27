// ===================================================================
// 【多供应商图片接口 · 注册表】
// 目标：让前端可以「自由选择」用哪家出图接口。当前内置两家：
//   - openai ：OpenAI 兼容接口（官方 api.openai.com 或云雾等中转都走这条），
//              出图走 /images/generations、/images/edits 或 /chat/completions。
//   - gemini ：Google Gemini。若 baseUrl 指向 generativelanguage.googleapis.com，
//              走 Google 原生 :generateContent；若指向 OpenAI 兼容中转，则按 chat 走。
//
// openai 这家的 key / baseUrl / 模型仍沿用原有「员工个人 → 接口分组 → .env」三级解析，
// 本文件只负责把它包装成统一的 ImageProvider，并新增 gemini 这家（默认读 .env 的 GEMINI_*）。
// ===================================================================

export type ProviderId = 'openai' | 'gemini' | string;

// 调用风格：决定 generate 路由用哪套请求/解析逻辑。
//  - 'openai'：OpenAI 兼容（/images/* 或 /chat/completions）
//  - 'gemini'：Google 原生 generateContent
export type ProviderStyle = 'openai' | 'gemini';

export interface ImageProvider {
  id: ProviderId;
  label: string;        // 给前端下拉显示的名字
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string[];
  style: ProviderStyle;
  configured: boolean;  // baseUrl 和 apiKey 都齐了才算可用
}

export function splitModels(value?: string | null): string[] {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

// 是否为 Google 原生接口域名（generativelanguage.googleapis.com 等 *.googleapis.com）。
export function isGoogleNativeBaseUrl(baseUrl: string): boolean {
  const raw = String(baseUrl || '').trim();
  if (!raw) return false;
  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return /(^|\.)googleapis\.com$/i.test(url.hostname);
  } catch {
    return /googleapis\.com/i.test(raw);
  }
}

// gemini 这家具体用哪种调用风格：指向 Google 原生域名就走原生，否则当作 OpenAI 兼容中转。
export function resolveGeminiStyle(baseUrl: string): ProviderStyle {
  return isGoogleNativeBaseUrl(baseUrl) ? 'gemini' : 'openai';
}

type EnvGetter = (name: string) => string;

// 从 .env 读取 gemini 这家的配置。
//  GEMINI_API_BASE_URL（默认 Google 原生 v1beta）
//  GEMINI_API_KEY
//  GEMINI_IMAGE_MODEL / GEMINI_IMAGE_MODELS（默认 gemini-2.5-flash-image，即「Nano Banana」）
export function getGeminiProviderFromEnv(getEnv: EnvGetter): ImageProvider {
  const baseUrl = (getEnv('GEMINI_API_BASE_URL') || 'https://generativelanguage.googleapis.com/v1beta').trim();
  const apiKey = (getEnv('GEMINI_API_KEY') || '').trim();
  const defaultModel = (getEnv('GEMINI_IMAGE_MODEL') || 'gemini-2.5-flash-image').trim();
  let models = splitModels(getEnv('GEMINI_IMAGE_MODELS'));
  if (!models.length) models = [defaultModel];
  if (defaultModel && !models.includes(defaultModel)) models.unshift(defaultModel);

  return {
    id: 'gemini',
    label: 'Google Gemini',
    baseUrl,
    apiKey,
    defaultModel: defaultModel || models[0] || 'gemini-2.5-flash-image',
    models,
    style: resolveGeminiStyle(baseUrl),
    configured: Boolean(baseUrl && apiKey),
  };
}

// 把原有已解析好的 openai 图片配置包装成 ImageProvider。
export function buildOpenAiProvider(input: {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string;
  groupName?: string | null;
}): ImageProvider {
  let models = splitModels(input.models);
  if (!models.length && input.defaultModel) models = [input.defaultModel];
  return {
    id: 'openai',
    label: input.groupName ? `OpenAI / 中转（${input.groupName}）` : 'OpenAI / 中转',
    baseUrl: input.baseUrl,
    apiKey: input.apiKey,
    defaultModel: input.defaultModel || models[0] || 'gpt-image-2-all',
    models,
    style: 'openai',
    configured: Boolean(input.baseUrl && input.apiKey),
  };
}

// 选模型：用户传来的模型若属于该供应商就用它，否则回退到该供应商默认模型。
// 避免「选了 gemini 这家却带着 gpt-image 的模型名」导致请求错乱。
export function pickModelForProvider(provider: ImageProvider, requested?: string): string {
  const m = String(requested || '').trim();
  if (m && provider.models.includes(m)) return m;
  return provider.defaultModel || provider.models[0] || m;
}

// 解析前端请求里的 provider 字段，找不到/未配置就回退到 openai。
export function resolveActiveProvider(
  providers: Record<string, ImageProvider>,
  requestedId?: string
): { active: ImageProvider; requestedFellBack: boolean } {
  const id = String(requestedId || 'openai').toLowerCase();
  const requested = providers[id];
  if (requested && requested.configured) return { active: requested, requestedFellBack: false };
  const openai = providers.openai;
  return { active: openai, requestedFellBack: Boolean(requestedId && requestedId !== 'openai') };
}

// 供 /api/models 用：把可用供应商整理成前端下拉需要的精简结构（只暴露已配置的）。
export function listImageProvidersForApi(input: {
  openaiModels: string[];
  openaiDefaultModel: string;
  openaiLabel?: string;
  getEnv: EnvGetter;
}): Array<{ id: ProviderId; label: string; models: string[]; defaultModel: string }> {
  const list: Array<{ id: ProviderId; label: string; models: string[]; defaultModel: string }> = [];

  list.push({
    id: 'openai',
    label: input.openaiLabel || 'OpenAI / 中转',
    models: input.openaiModels.length ? input.openaiModels : [input.openaiDefaultModel],
    defaultModel: input.openaiDefaultModel,
  });

  const gemini = getGeminiProviderFromEnv(input.getEnv);
  if (gemini.configured) {
    list.push({ id: 'gemini', label: gemini.label, models: gemini.models, defaultModel: gemini.defaultModel });
  }

  return list;
}
