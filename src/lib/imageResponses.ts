export type NormalizedImageResult = {
  url: string;
  label: string;
  revised_prompt?: string;
};

function isLikelyBase64(value: string) {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length < 32) return false;
  if (trimmed.startsWith('data:image/')) return false;
  if (/^https?:\/\//i.test(trimmed)) return false;
  return /^[A-Za-z0-9+/]+={0,2}$/.test(trimmed);
}

function toImageUrl(value: any, mime = 'image/png'): string {
  if (!value) return '';
  if (typeof value === 'string') {
    const text = value.trim();
    if (!text) return '';
    if (text.startsWith('data:image/')) return text;
    if (/^https?:\/\//i.test(text)) return text;
    if (isLikelyBase64(text)) return `data:${mime};base64,${text}`;
    return '';
  }
  if (typeof value === 'object') {
    return toImageUrl(value.url || value.href || value.b64_json || value.image_base64 || value.base64 || value.data || value.result, value.mime_type || value.mimeType || mime);
  }
  return '';
}

function urlsFromText(text: string) {
  const urls: string[] = [];
  if (!text) return urls;
  for (const match of text.matchAll(/!\[[^\]]*\]\((.*?)\)/g)) {
    const url = toImageUrl(match[1]);
    if (url) urls.push(url);
  }
  for (const match of text.matchAll(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/g)) {
    urls.push(match[0]);
  }
  if (!urls.length) {
    for (const match of text.matchAll(/https?:\/\/[^\s)"']+\.(?:png|jpe?g|webp|gif)(?:\?[^\s)"']*)?/gi)) {
      urls.push(match[0]);
    }
  }
  return urls;
}

function pushImage(
  images: NormalizedImageResult[],
  value: any,
  label: string,
  revised_prompt?: string,
  mime = 'image/png'
) {
  const url = toImageUrl(value, mime);
  if (url) images.push({ url, label, revised_prompt });
}

function inspectContentParts(images: NormalizedImageResult[], content: any, labelPrefix: string) {
  if (typeof content === 'string') {
    urlsFromText(content).forEach((url, index) => {
      images.push({ url, label: `${labelPrefix} ${index + 1}` });
    });
    return;
  }

  if (!Array.isArray(content)) return;

  content.forEach((part: any, index: number) => {
    if (!part) return;
    const inline = part.inline_data || part.inlineData;
    const mime = inline?.mime_type || inline?.mimeType || part.mime_type || part.mimeType || 'image/png';
    pushImage(
      images,
      part.image_url || part.url || part.b64_json || part.image_base64 || part.base64 || part.result || inline?.data,
      `${labelPrefix} ${index + 1}`,
      part.revised_prompt,
      mime
    );
    if (typeof part.text === 'string') {
      urlsFromText(part.text).forEach((url) => images.push({ url, label: `${labelPrefix} ${index + 1}` }));
    }
  });
}

export function normalizeImageResults(apiJson: any): NormalizedImageResult[] {
  const images: NormalizedImageResult[] = [];

  const inspectList = (list: any[], labelPrefix: string) => {
    list.forEach((item: any, index: number) => {
      if (typeof item === 'string') {
        pushImage(images, item, `${labelPrefix} ${index + 1}`);
        return;
      }

      const inline = item?.inline_data || item?.inlineData;
      const mime = inline?.mime_type || inline?.mimeType || item?.mime_type || item?.mimeType || 'image/png';
      pushImage(
        images,
        item?.url ||
          item?.image_url ||
          item?.result_url ||
          item?.output_url ||
          item?.b64_json ||
          item?.image_base64 ||
          item?.base64 ||
          item?.data ||
          item?.result ||
          inline?.data,
        item?.label || item?.revised_prompt || `${labelPrefix} ${index + 1}`,
        item?.revised_prompt,
        mime
      );

      inspectContentParts(images, item?.content, `${labelPrefix} ${index + 1}`);
    });
  };

  if (Array.isArray(apiJson?.data)) inspectList(apiJson.data, '生成结果');
  if (Array.isArray(apiJson?.images)) inspectList(apiJson.images, '生成结果');
  if (Array.isArray(apiJson?.output)) inspectList(apiJson.output, '生成结果');

  const message = apiJson?.choices?.[0]?.message;
  if (message) {
    if (Array.isArray(message.images)) inspectList(message.images, '生成结果');
    inspectContentParts(images, message.content, '生成结果');
  }

  const parts = apiJson?.candidates?.[0]?.content?.parts;
  if (Array.isArray(parts)) inspectContentParts(images, parts, '生成结果');

  pushImage(
    images,
    apiJson?.url ||
      apiJson?.image_url ||
      apiJson?.result_url ||
      apiJson?.output_url ||
      apiJson?.b64_json ||
      apiJson?.image_base64 ||
      apiJson?.base64 ||
      apiJson?.result,
    apiJson?.message || '生成结果'
  );

  const seen = new Set<string>();
  return images.filter((image) => image.url && !seen.has(image.url) && (seen.add(image.url), true));
}

function asText(value: any): string {
  if (!value) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'object') {
    return String(value.message || value.error || value.label || value.detail || '').trim();
  }
  return String(value).trim();
}

export function summarizeImageResponseError(apiJson: any): string {
  const errorMeta = [apiJson?.error?.status, apiJson?.error?.type, apiJson?.error?.code]
    .map(asText)
    .filter(Boolean)
    .join(' / ');
  const directError =
    apiJson?.error?.message ||
    apiJson?.error?.details ||
    apiJson?.error?.detail ||
    apiJson?.error ||
    apiJson?.message ||
    apiJson?.raw ||
    apiJson?.detail;
  const directText = asText(directError);
  if (directText) return [errorMeta, directText].filter(Boolean).join('：').slice(0, 500);

  if (Array.isArray(apiJson?.errors)) {
    const text = apiJson.errors.map(asText).filter(Boolean).join('\n');
    if (text) return text.slice(0, 500);
  }

  const lists = [apiJson?.images, apiJson?.data, apiJson?.output].filter(Array.isArray) as any[][];
  for (const list of lists) {
    const text = list
      .map((item) => {
        if (typeof item === 'string') return '';
        if (toImageUrl(item)) return '';
        return asText(item?.error || item?.message || item?.label || item?.status);
      })
      .filter(Boolean)
      .join('\n');
    if (text) return text.slice(0, 500);
  }

  const finishReason = asText(apiJson?.candidates?.[0]?.finishReason || apiJson?.choices?.[0]?.finish_reason);
  if (finishReason) return `上游未返回图片，结束原因：${finishReason}`.slice(0, 500);

  return '';
}
