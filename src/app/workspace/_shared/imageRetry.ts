const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504, 520, 521, 522, 523, 524]);
const NON_RETRYABLE_STATUS = new Set([400, 401, 403, 404, 422]);

function clampInt(value: string | number | undefined, fallback: number, min: number, max: number) {
  const parsed = typeof value === 'number' ? value : parseInt(String(value || ''), 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

export function getClientImageRetryLimit(value = process.env.NEXT_PUBLIC_IMAGE_RETRY) {
  return clampInt(value, 2, 0, 3);
}

export function getClientImageConcurrency(value = process.env.NEXT_PUBLIC_IMAGE_CONCURRENCY) {
  return clampInt(value, 2, 1, 4);
}

export function getImageRetryDelayMs(retryIndex: number) {
  return retryIndex <= 1 ? 1500 : 3000;
}

export function sanitizeUpstreamErrorMessage(value: unknown, fallback = '服务商繁忙，请稍后重试。') {
  let text = '';
  if (value instanceof Error) text = value.message;
  else if (typeof value === 'string') text = value;
  else if (value && typeof value === 'object') {
    const item = value as Record<string, unknown>;
    text = String(item.message || item.error || item.detail || item.status || '');
  }

  text = text.trim() || fallback;
  text = text
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]{16,}/gi, 'Bearer [已隐藏]')
    .replace(/sk-[A-Za-z0-9_-]{12,}/gi, 'sk-[已隐藏]')
    .replace(/(x-goog-api-key\s*[:=]\s*)[A-Za-z0-9._~-]{12,}/gi, '$1[已隐藏]')
    .replace(/((?:api[_-]?key|access[_-]?token|authorization|token|key)\s*[:=]\s*)[A-Za-z0-9._~+/=-]{16,}/gi, '$1[已隐藏]')
    .replace(/[A-Za-z0-9._~+/=-]{48,}/g, '[疑似密钥已隐藏]');

  return text.length > 500 ? `${text.slice(0, 500)}...` : text;
}

export function isRetryableImageError(error: unknown) {
  const err = error as { name?: string; status?: number; message?: string };
  const status = Number(err?.status || 0);
  const message = String(err?.message || error || '').toLowerCase();

  if (message.includes('organization must be verified')) return false;
  if (message.includes('invalid api key') || message.includes('unauthorized') || message.includes('forbidden')) return false;
  if (message.includes('permission') || message.includes('参数错误') || message.includes('invalid_request')) return false;
  if (NON_RETRYABLE_STATUS.has(status)) return false;

  if (err?.name === 'AbortError') return true;
  if (RETRYABLE_STATUS.has(status)) return true;
  if (message.includes('timeout') || message.includes('timed out') || message.includes('等待超时')) return true;
  if (message.includes('fetch failed') || message.includes('failed to fetch') || message.includes('network')) return true;
  if (message.includes('econnreset') || message.includes('etimedout') || message.includes('socket hang up')) return true;
  if (message.includes('接口已返回') && (message.includes('没有') || message.includes('未返回'))) return true;
  if (message.includes('没有拿到图片') || message.includes('未识别到图片') || message.includes('未返回可用图片')) return true;

  return false;
}
