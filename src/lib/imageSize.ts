export const IMAGE_SIZE_BY_RATIO: Record<string, Record<string, string>> = {
  '1024x1024': {
    '1:1': '1024x1024',
    '3:4': '864x1152',
    '4:3': '1152x864',
    '9:16': '768x1360',
    '16:9': '1360x768',
  },
  '1536x1536': {
    '1:1': '1536x1536',
    '3:4': '1152x1536',
    '4:3': '1536x1152',
    '9:16': '1152x2048',
    '16:9': '2048x1152',
  },
  '2048x2048': {
    '1:1': '2048x2048',
    '3:4': '1536x2048',
    '4:3': '2048x1536',
    '9:16': '1536x2736',
    '16:9': '2736x1536',
  },
};

export function deriveRequestedImageSize(rawSize: string, ratio: string) {
  const base = String(rawSize || '1024x1024').trim();
  const cleanRatio = String(ratio || '1:1').trim();
  return IMAGE_SIZE_BY_RATIO[base]?.[cleanRatio] || base;
}

export function isOpenAIImageSizeShapeValid(size: string) {
  const match = String(size || '').match(/^(\d+)x(\d+)$/);
  if (!match) return size === 'auto';

  const width = Number(match[1]);
  const height = Number(match[2]);
  const longEdge = Math.max(width, height);
  const shortEdge = Math.min(width, height);
  const pixels = width * height;

  return (
    width % 16 === 0 &&
    height % 16 === 0 &&
    longEdge <= 3840 &&
    longEdge / shortEdge <= 3 &&
    pixels >= 655360 &&
    pixels <= 8294400
  );
}
