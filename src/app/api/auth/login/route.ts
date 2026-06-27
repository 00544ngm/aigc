import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';
import { verifyPassword } from '@/lib/password';

export const dynamic = 'force-dynamic';

function normalizeUsername(value: string) {
  return value.trim().toLowerCase();
}

function isValidUsername(username: string) {
  return /^[a-z0-9_-]{2,32}$/.test(username);
}

export async function POST(req: Request) {
  try {
    const body = await req.json().catch(() => ({}));
    const username = normalizeUsername(String(body.username || ''));
    const password = String(body.password || '');

    if (!username || !isValidUsername(username) || !password) {
      return NextResponse.json({ error: '用户名或密码不正确。' }, { status: 401 });
    }

    const client = createServerClient();
    const { data: authRows, error: authError } = await client
      .from('auth_users')
      .select('id,username,password_hash,created_at')
      .eq('username', username)
      .limit(1);

    if (authError) throw new Error(authError.message);
    const authUser = Array.isArray(authRows) ? authRows[0] : null;
    if (!authUser || !(await verifyPassword(password, authUser.password_hash))) {
      return NextResponse.json({ error: '用户名或密码不正确。' }, { status: 401 });
    }

    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id,username,full_name,role,status,created_at,updated_at')
      .eq('id', authUser.id)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);
    if (!profile) return NextResponse.json({ error: '账号资料不存在，请联系管理员。' }, { status: 403 });
    if (profile.status !== 'active') return NextResponse.json({ error: '账号已被禁用，请联系管理员。' }, { status: 403 });

    const token = client.signUser({ id: authUser.id, username: authUser.username, created_at: authUser.created_at });

    return NextResponse.json({
      ok: true,
      session: {
        access_token: token,
        user: { id: authUser.id, username: authUser.username },
      },
      profile,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 500 });
  }
}
