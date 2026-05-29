export function svgDataUrl(title: string, subtitle: string) {
  const safeTitle = escapeXml(title).slice(0, 80);
  const safeSubtitle = escapeXml(subtitle).slice(0, 180);
  const svg = `
  <svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect width="1024" height="1024" fill="#111827"/>
    <rect x="70" y="70" width="884" height="884" rx="48" fill="#1f2937" stroke="#fb923c" stroke-width="6"/>
    <text x="512" y="420" fill="#ffffff" font-size="58" font-family="Arial, sans-serif" text-anchor="middle" font-weight="700">SANHE MOCK IMAGE</text>
    <text x="512" y="510" fill="#fb923c" font-size="36" font-family="Arial, sans-serif" text-anchor="middle">${safeTitle}</text>
    <foreignObject x="140" y="570" width="744" height="260">
      <div xmlns="http://www.w3.org/1999/xhtml" style="color:#d1d5db;font-family:Arial,sans-serif;font-size:28px;line-height:1.35;text-align:center;word-break:break-word;">${safeSubtitle}</div>
    </foreignObject>
  </svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`;
}

function escapeXml(value: string) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
