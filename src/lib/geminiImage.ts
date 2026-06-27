// ===================================================================
// 【Google Gemini 原生出图】
// 走 Google 原生 Generative Language API 的 :generateContent。
// 与 OpenAI 的 /images/* 完全不同：请求是「多模态对话」，图片以 base64 内联返回。
// 出图模型：gemini-2.5-flash-image（俗称 Nano Banana）。
//
// 真正的 fetch / 重试 / 全局并发闸门 仍由 generate/route.ts 统一处理，
// 这里只负责「拼请求体、拼 URL、解析返回、整理报错」，便于复用与单测。
// ===================================================================

import { normalizeImageResults, type NormalizedImageResult } from './imageResponses';

// data URL（data:image/png;base64,xxx）或裸 base64 → Gemini 的 inlineData。
export function dataUrlToInlineData(dataUrl: string): { mimeType: string; data: string } {
  const s = String(dataUrl || '').trim();
  const comma = s.indexOf(',');
  if (s.startsWith('data:') && comma > -1) {
    const meta = s.slice(5, comma);            // 例如 image/png;base64
    const mimeType = (meta.split(';')[0] || 'image/png').trim() || 'image/png';
    const data = s.slice(comma + 1);
    return { mimeType, data };
  }
  // 已经是裸 base64
  return { mimeType: 'image/png', data: s };
}

// 拼 generateContent 请求体：文本提示词 + 若干参考图（图生图/局部修改时用）。
// generationConfig.responseModalities 带上 IMAGE，模型才会回图。
export function buildGeminiGenerateContentBody(prompt: string, references: string[]) {
  const parts: Array<Record<string, unknown>> = [{ text: prompt }];
  for (const ref of references || []) {
    if (!ref) continue;
    parts.push({ inlineData: dataUrlToInlineData(ref) });
  }
  return {
    contents: [{ role: 'user', parts }],
    generationConfig: {
      responseModalities: ['IMAGE', 'TEXT'],
    },
  };
}

// 拼 URL：{baseUrl}/models/{model}:generateContent
// baseUrl 形如 https://generativelanguage.googleapis.com/v1beta
export function geminiGenerateContentUrl(baseUrl: string, model: string): string {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  const m = String(model || '').trim();
  return `${base}/models/${m}:generateContent`;
}

// Gemini 的鉴权头：用 x-goog-api-key（比放 query 更干净）。
export function geminiAuthHeaders(apiKey: string): Record<string, string> {
  return {
    'x-goog-api-key': apiKey,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

// 解析返回里的图片。normalizeImageResults 已覆盖 candidates[].content.parts[].inline_data，
// 这里直接复用，保证和其它接口的解析口径一致。
export function parseGeminiImages(json: any): NormalizedImageResult[] {
  return normalizeImageResults(json);
}

// 整理 Gemini 的报错，方便在前端卡片上看清原因（被安全策略拦截、配额、模型名错等）。
export function summarizeGeminiError(json: any, status: number): string {
  const directError = json?.error?.message || json?.error?.status || json?.message;
  if (directError) return String(directError).slice(0, 500);

  const blockReason = json?.promptFeedback?.blockReason;
  if (blockReason) return `Gemini 拒绝了该请求（${blockReason}），通常是提示词或参考图触发了安全策略。`;

  const finishReason = json?.candidates?.[0]?.finishReason;
  if (finishReason && String(finishReason).toUpperCase() !== 'STOP') {
    return `Gemini 中止生成（finishReason=${finishReason}）。`;
  }

  if (typeof json?.raw === 'string' && json.raw.trim()) return json.raw.slice(0, 500);
  return `Gemini 接口返回 HTTP ${status}，但未识别到图片。`;
}
