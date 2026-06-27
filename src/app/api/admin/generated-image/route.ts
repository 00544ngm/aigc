import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';

export const dynamic = 'force-dynamic';

function getBearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

function getGeneratedImagesDir() {
  const configured = process.env.GENERATED_IMAGES_DIR || './generated-images';
  return path.isAbsolute(configured) ? configured : path.resolve(/* turbopackIgnore: true */ process.cwd(), configured);
}

function contentTypeFor(file: string) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  if (ext === '.gif') return 'image/gif';
  return 'image/jpeg';
}

async function requireAdmin(req: NextRequest) {
  const client = createServerClient();
  const token = getBearerToken(req);
  if (!token) throw new Error('未登录或 token 为空。');

  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token);

  if (userError || !user) throw new Error('登录状态失效，请重新登录。');

  const { data: profile, error } = await client
    .from('profiles')
    .select('id,username,role,status')
    .eq('id', user.id)
    .maybeSingle();

  if (error || !profile) throw new Error('没有读取到当前管理员资料。');
  if (profile.role !== 'admin' || profile.status !== 'active') throw new Error('当前账号不是 active admin，不能查看生成图片。');
}

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);

    const file = String(req.nextUrl.searchParams.get('file') || '').replace(/\\/g, '/');
    if (!file || path.isAbsolute(file) || file.split('/').includes('..')) {
      return NextResponse.json({ error: '图片路径无效。' }, { status: 400 });
    }

    const root = getGeneratedImagesDir();
    const target = path.resolve(root, file);
    const relative = path.relative(root, target);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return NextResponse.json({ error: '图片路径越界。' }, { status: 400 });
    }

    const bytes = await readFile(target);
    return new NextResponse(bytes, {
      headers: {
        'content-type': contentTypeFor(target),
        'cache-control': 'private, max-age=300',
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
