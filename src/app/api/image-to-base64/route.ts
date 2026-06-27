import dns from 'node:dns/promises';
import net from 'node:net';
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';

export const dynamic = 'force-dynamic';

const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 20000;

class HttpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function bearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

async function requireUser(req: NextRequest) {
  const token = bearerToken(req);
  if (!token) throw new HttpError('未登录或 token 为空。', 401);

  const client = createServerClient();
  const {
    data: { user },
    error,
  } = await client.auth.getUser(token);

  if (error || !user) throw new HttpError('登录状态失效，请重新登录。', 401);

  const { data: profile, error: profileError } = await client
    .from('profiles')
    .select('id,status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile || profile.status !== 'active') {
    throw new HttpError('当前账号不可用，请重新登录。', 401);
  }
}

function normalizeHost(hostname: string) {
  return hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '').toLowerCase();
}

function privateIpv4(ip: string) {
  const parts = ip.split('.').map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return false;
  }
  const [a, b] = parts;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

function blockedIpAddress(hostname: string) {
  const host = normalizeHost(hostname);
  const ipType = net.isIP(host);
  if (!ipType) return false;

  if (ipType === 4) return privateIpv4(host);

  const compact = host.replace(/^0:0:0:0:0:ffff:/, '::ffff:');
  if (compact === '::' || compact === '::1' || compact === '0:0:0:0:0:0:0:1') return true;
  if (compact.startsWith('fe80:') || compact.startsWith('fc') || compact.startsWith('fd')) return true;
  if (compact.startsWith('::ffff:')) return privateIpv4(compact.slice('::ffff:'.length));
  return false;
}

function blockedHostname(hostname: string) {
  const host = normalizeHost(hostname);
  return host === 'localhost' || host.endsWith('.localhost') || blockedIpAddress(host);
}

async function validateRemoteUrl(rawUrl: string) {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new HttpError('图片 URL 格式无效。', 400);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError('只支持 http/https 图片 URL。', 400);
  }

  if (blockedHostname(parsed.hostname)) {
    throw new HttpError('不允许读取本机、回环或内网地址。', 400);
  }

  const hostname = normalizeHost(parsed.hostname);
  if (!net.isIP(hostname)) {
    let addresses: Array<{ address: string }>;
    try {
      addresses = await dns.lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new HttpError('图片 URL 主机无法解析。', 400);
    }
    if (!addresses.length || addresses.some((item) => blockedIpAddress(item.address))) {
      throw new HttpError('不允许读取解析到内网或回环地址的图片 URL。', 400);
    }
  }

  return parsed;
}

async function readLimitedBody(res: Response) {
  const contentLength = Number(res.headers.get('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > MAX_IMAGE_BYTES) {
    throw new HttpError('图片太大，超过 25MB，建议先下载压缩后再上传。', 413);
  }

  if (!res.body) {
    const arrayBuffer = await res.arrayBuffer();
    if (arrayBuffer.byteLength > MAX_IMAGE_BYTES) {
      throw new HttpError('图片太大，超过 25MB，建议先下载压缩后再上传。', 413);
    }
    return Buffer.from(arrayBuffer);
  }

  const reader = res.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > MAX_IMAGE_BYTES) {
      throw new HttpError('图片太大，超过 25MB，建议先下载压缩后再上传。', 413);
    }
    chunks.push(Buffer.from(value));
  }

  return Buffer.concat(chunks, total);
}

export async function POST(req: NextRequest) {
  try {
    await requireUser(req);

    const body = await req.json().catch(() => ({}));
    const url = String(body?.url || '').trim();

    if (!url) {
      return NextResponse.json({ error: '缺少图片 URL。' }, { status: 400 });
    }

    const parsed = await validateRemoteUrl(url);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const res = await fetch(parsed, {
        method: 'GET',
        redirect: 'error',
        signal: controller.signal,
        cache: 'no-store',
        headers: {
          'User-Agent': 'SANHE-Image-Proxy/1.0',
          Accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
        },
      });

      if (!res.ok) {
        return NextResponse.json({ error: `远程图片读取失败，HTTP ${res.status}` }, { status: 502 });
      }

      const contentType = res.headers.get('content-type') || 'image/png';
      if (!contentType.startsWith('image/')) {
        return NextResponse.json({ error: `远程地址不是图片：${contentType}` }, { status: 400 });
      }

      const bytes = await readLimitedBody(res);
      const dataUrl = `data:${contentType};base64,${bytes.toString('base64')}`;
      return NextResponse.json({ dataUrl });
    } finally {
      clearTimeout(timer);
    }
  } catch (err: any) {
    const status = err instanceof HttpError ? err.status : err?.name === 'AbortError' ? 504 : 500;
    const message = err?.name === 'AbortError' ? '远程图片读取超时。' : err?.message || String(err);
    return NextResponse.json({ error: message }, { status });
  }
}
