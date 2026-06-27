import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';
import { hashPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

class HttpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

function getBearerToken(req: Request) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

function normalizeUsername(value: unknown) {
  return String(value || '').trim().toLowerCase();
}

async function requireAdmin(req: Request) {
  const client = createServerClient();
  const token = getBearerToken(req);
  if (!token) throw new HttpError('未登录或登录 token 为空。', 401);

  const {
    data: { user },
    error: userError,
  } = await client.auth.getUser(token);

  if (userError || !user) throw new HttpError('登录状态已失效，请重新登录。', 401);

  const { data: adminProfile, error: adminProfileError } = await client
    .from('profiles')
    .select('id,username,role,status')
    .eq('id', user.id)
    .single();

  if (adminProfileError || !adminProfile) throw new HttpError('没有读取到当前管理员资料。', 403);
  if (adminProfile.role !== 'admin' || adminProfile.status !== 'active') {
    throw new HttpError('当前账号不是 active admin，不能重置成员密码。', 403);
  }

  return client;
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function POST(req: Request) {
  try {
    const client = await requireAdmin(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const userId = String(body.userId || '').trim();
    const username = normalizeUsername(body.username);
    const newPassword = String(body.newPassword || '').trim();

    if (!userId && !username) throw new HttpError('缺少成员 id 或 username。', 400);
    if (!newPassword || newPassword.length < 6) throw new HttpError('新密码至少需要 6 位。', 400);

    const query = client.from('auth_users').select('id,username').limit(1);
    const { data: target, error: targetError } = await (userId
      ? query.eq('id', userId).maybeSingle()
      : query.eq('username', username).maybeSingle());

    if (targetError) throw new Error(targetError.message);
    if (!target) throw new HttpError('没有找到要重置密码的成员。', 404);

    const passwordHash = await hashPassword(newPassword);
    const { error: updateError } = await client
      .from('auth_users')
      .update({ password_hash: passwordHash, updated_at: new Date().toISOString() })
      .eq('id', target.id);

    if (updateError) throw new Error(updateError.message);

    return NextResponse.json({
      ok: true,
      message: `已重置 ${target.username} 的密码。`,
      user: { id: target.id, username: target.username },
    });
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
