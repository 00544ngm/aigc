import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';
import { parseUsageLogQuery, usageLogHasFailures } from '@/lib/usageLogDetails';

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
  if (profile.role !== 'admin' || profile.status !== 'active') throw new Error('当前账号不是 active admin，不能读取使用记录。');

  return client;
}

export async function GET(req: NextRequest) {
  try {
    const client = await requireAdmin(req);
    const filters = parseUsageLogQuery(req.nextUrl.searchParams);
    let query = client
      .from('usage_logs')
      .select('id,user_id,username,action,model,image_count,prompt,api_group_id,api_group_name,attempt_count,metadata,result_url,created_at')
      .gte('created_at', filters.startIso);

    if (filters.endIso) query = query.lte('created_at', filters.endIso);
    if (filters.username) query = query.eq('username', filters.username);
    if (filters.action) query = query.eq('action', filters.action);

    const { data, error } = await query
      .order('created_at', { ascending: false })
      .limit(2000);

    if (error) throw new Error(error.message);
    const logs = filters.onlyFailed ? (data || []).filter(usageLogHasFailures) : data || [];
    return NextResponse.json({ ok: true, logs, filters });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
