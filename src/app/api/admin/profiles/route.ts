import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';

export const dynamic = 'force-dynamic';

function getBearerToken(req: NextRequest) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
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
  if (profile.role !== 'admin' || profile.status !== 'active') throw new Error('当前账号不是 active admin，不能读取员工账号。');

  return client;
}

export async function GET(req: NextRequest) {
  try {
    const client = await requireAdmin(req);
    const { data, error } = await client
      .from('profiles')
      .select(
        'id,username,full_name,role,status,api_group_id,image_base_url,image_api_key,image_default_model,image_models,vision_base_url,vision_api_key,vision_default_model,vision_models,api_note,created_at,updated_at'
      )
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return NextResponse.json({ ok: true, users: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
