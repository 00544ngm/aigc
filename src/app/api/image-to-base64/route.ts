import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const url = String(body?.url || '').trim();

    if (!url) {
      return NextResponse.json({ error: '缺少图片 URL' }, { status: 400 });
    }

    if (!/^https?:\/\//i.test(url)) {
      return NextResponse.json({ error: '只支持 http/https 图片 URL' }, { status: 400 });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);

    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
      headers: {
        'User-Agent': 'SANHE-Image-Proxy/1.0',
        Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
      },
    });

    clearTimeout(timer);

    if (!res.ok) {
      return NextResponse.json({ error: `远程图片读取失败，HTTP ${res.status}` }, { status: 502 });
    }

    const contentType = res.headers.get('content-type') || 'image/png';

    if (!contentType.startsWith('image/')) {
      return NextResponse.json({ error: `远程地址不是图片：${contentType}` }, { status: 400 });
    }

    const arrayBuffer = await res.arrayBuffer();

    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      return NextResponse.json({ error: '图片太大，超过 25MB，建议先下载压缩后再上传。' }, { status: 413 });
    }

    const base64 = Buffer.from(arrayBuffer).toString('base64');
    const dataUrl = `data:${contentType};base64,${base64}`;

    return NextResponse.json({ dataUrl });
  } catch (err: any) {
    const message = err?.name === 'AbortError' ? '远程图片读取超时' : err?.message || String(err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
