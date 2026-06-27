import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';

export const dynamic = 'force-dynamic';

type TargetUser = {
  id: string;
  username: string;
  role: 'admin' | 'employee' | null;
  status: 'active' | 'disabled' | null;
};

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
    throw new HttpError('当前账号不是 active admin，不能删除成员。', 403);
  }

  return { client, currentUser: user };
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export async function POST(req: Request) {
  try {
    const { client, currentUser } = await requireAdmin(req);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
    const userId = String(body.userId || '').trim();
    const username = normalizeUsername(body.username);

    if (!userId && !username) throw new HttpError('缺少成员 id 或 username。', 400);

    const deleted = await client.withTransaction(async (transaction) => {
      const targetResult = await transaction.query<TargetUser>(
        `select a.id, a.username, p.role, p.status
         from public.auth_users a
         left join public.profiles p on p.id = a.id
         where ($1 <> '' and a.id::text = $1) or ($2 <> '' and a.username = $2)
         limit 1`,
        [userId, username]
      );

      const target = targetResult.rows[0];
      if (!target) throw new HttpError('没有找到要删除的成员。', 404);
      if (target.id === currentUser.id) throw new HttpError('不能删除当前登录的管理员自己。', 400);

      if (target.role === 'admin' && target.status === 'active') {
        const activeAdminCount = await transaction.query<{ count: string }>(
          `select count(*)::text as count
           from public.profiles
           where role = 'admin' and status = 'active' and id <> $1`,
          [target.id]
        );
        if (Number(activeAdminCount.rows[0]?.count || 0) < 1) {
          throw new HttpError('不能删除最后一个 active 管理员，否则后台会被锁死。', 400);
        }
      }

      await transaction.query(
        `update public.usage_logs
         set username = $2
         where user_id = $1 and (username is null or username = '')`,
        [target.id, target.username]
      );

      const deleteResult = await transaction.query<{ id: string; username: string }>(
        'delete from public.auth_users where id = $1 returning id, username',
        [target.id]
      );

      if (!deleteResult.rowCount) throw new HttpError('成员删除失败，请刷新后重试。', 404);
      return deleteResult.rows[0];
    });

    return NextResponse.json({
      ok: true,
      message: `已删除成员 ${deleted.username}。`,
      user: { id: deleted.id, username: deleted.username },
    });
  } catch (err: unknown) {
    if (err instanceof HttpError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }

    return NextResponse.json({ error: errorMessage(err) }, { status: 500 });
  }
}
