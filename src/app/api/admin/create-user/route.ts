import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';
import { hashPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

type UserRole = 'admin' | 'employee';
type UserStatus = 'active' | 'disabled';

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

function isValidUsername(username: string) {
  return /^[a-z0-9_-]{2,32}$/.test(username);
}

function parseRole(value: unknown): UserRole {
  if (value == null || value === '') return 'employee';
  if (value === 'admin' || value === 'employee') return value;
  throw new HttpError('角色只能是 admin 或 employee。', 400);
}

function parseStatus(value: unknown): UserStatus {
  if (value == null || value === '') return 'active';
  if (value === 'active' || value === 'disabled') return value;
  throw new HttpError('状态只能是 active 或 disabled。', 400);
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
    throw new HttpError('当前账号不是 active admin，不能新增成员。', 403);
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

    const username = normalizeUsername(body.username);
    const password = String(body.password || '').trim();
    const fullName = String(body.fullName || '').trim();
    const role = parseRole(body.role);
    const status = parseStatus(body.status);
    const apiGroupId = String(body.apiGroupId || '').trim() || null;

    if (!username || !isValidUsername(username)) {
      return NextResponse.json(
        { error: '用户名只能包含小写字母、数字、下划线或短横线，长度 2-32 位。' },
        { status: 400 }
      );
    }

    if (!password || password.length < 6) {
      return NextResponse.json({ error: '成员密码至少需要 6 位。' }, { status: 400 });
    }

    const passwordHash = await hashPassword(password);
    const now = new Date().toISOString();
    const userId = randomUUID();

    const created = await client.withTransaction(async (transaction) => {
      const duplicate = await transaction.query('select id from public.auth_users where username = $1 limit 1', [
        username,
      ]);
      if (duplicate.rowCount) throw new HttpError('这个用户名已经存在，请换一个用户名。', 409);

      if (apiGroupId) {
        const group = await transaction.query('select id from public.api_groups where id = $1 limit 1', [apiGroupId]);
        if (!group.rowCount) throw new HttpError('选择的接口组不存在，请刷新后重试。', 400);
      }

      const authUser = await transaction.query<{ id: string; username: string; created_at: Date }>(
        `insert into public.auth_users (id, username, password_hash, created_at, updated_at)
         values ($1, $2, $3, $4, $4)
         returning id, username, created_at`,
        [userId, username, passwordHash, now]
      );

      await transaction.query(
        `insert into public.profiles (id, username, full_name, role, status, api_group_id, created_at, updated_at)
         values ($1, $2, $3, $4, $5, $6, $7, $7)`,
        [userId, username, fullName || null, role, status, apiGroupId, now]
      );

      return authUser.rows[0];
    });

    return NextResponse.json({
      ok: true,
      message: `已新增成员：${username}，角色：${role}，状态：${status}`,
      user: {
        id: created.id,
        username: created.username,
        fullName: fullName || null,
        role,
        status,
        apiGroupId,
        createdAt: created.created_at,
      },
    });
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    const message = errorMessage(err);
    const status = message.includes('duplicate key') ? 409 : 500;
    return NextResponse.json(
      {
        error: status === 409 ? '这个用户名已经存在，请换一个用户名。' : message,
      },
      { status }
    );
  }
}
