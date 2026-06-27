import { NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';

export const dynamic = 'force-dynamic';

function getBearerToken(req: Request) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

export async function GET(req: Request) {
  try {
    const token = getBearerToken(req);
    if (!token) return NextResponse.json({ error: '未登录或 token 为空。' }, { status: 401 });

    const client = createServerClient();
    const {
      data: { user },
      error: userError,
    } = await client.auth.getUser(token);

    if (userError || !user) return NextResponse.json({ error: '登录状态已失效，请重新登录。' }, { status: 401 });

    const { data: profile, error: profileError } = await client
      .from('profiles')
      .select('id,username,full_name,role,status,api_group_id,created_at,updated_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) throw new Error(profileError.message);
    if (!profile) return NextResponse.json({ error: `profiles 表里没有当前登录账号：${user.username}` }, { status: 403 });
    if (profile.status !== 'active') {
      return NextResponse.json({ error: `账号状态不是 active，当前状态：${profile.status}` }, { status: 403 });
    }

    return NextResponse.json({ ok: true, user, profile });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 500 });
  }
}
