export function getEditImageFieldName(referenceCount: number) {
  return referenceCount > 1 ? 'image[]' : 'image';
}

export function isOfficialOpenAIBaseUrl(baseUrl: string) {
  const raw = String(baseUrl || '').trim();
  if (!raw) return false;

  try {
    const url = new URL(raw.includes('://') ? raw : `https://${raw}`);
    return url.hostname.toLowerCase() === 'api.openai.com';
  } catch {
    return /^https?:\/\/api\.openai\.com(?:\/|$)/i.test(raw);
  }
}

export function resolveImageModelForProvider(model: string, baseUrl: string) {
  const value = String(model || '').trim();
  if (!isOfficialOpenAIBaseUrl(baseUrl)) return value;

  const officialAliases: Record<string, string> = {
    'gpt-image-2-all': 'gpt-image-2',
    'gpt-image-2-latest': 'gpt-image-2',
  };

  return officialAliases[value.toLowerCase()] || value;
}
