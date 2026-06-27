import { NextRequest, NextResponse } from 'next/server';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { cleanupOldUsageLogs } from '@/lib/usageLogs';

export const dynamic = 'force-dynamic';

function createAdminClient() {
  return getSupabaseAdmin();
}

async function assertActiveUser(req: NextRequest) {
  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) throw new Error('NO_ACCESS_TOKEN：历史记录请求没有携带登录 token');

  const supabaseAdmin = createAdminClient();
  const { data: { user }, error: userError } = await supabaseAdmin.auth.getUser(token);
  if (userError || !user) throw new Error(userError?.message || 'INVALID_TOKEN：登录 token 无效');

  const { data: profile, error: profileError } = await supabaseAdmin
    .from('profiles')
    .select('id,status')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError) throw new Error(`读取 profiles 失败：${profileError.message}`);
  if (!profile) throw new Error(`profiles 表里没有当前账号：${user.username}`);
  if (profile.status !== 'active') throw new Error(`账号状态不是 active，当前状态：${profile.status}`);

  await cleanupOldUsageLogs(supabaseAdmin);
}

export async function GET(req: NextRequest) {
  try {
    await assertActiveUser(req);
    return NextResponse.json({
      ok: true,
      promptHistory: [],
      imageHistory: [],
      retentionHours: 0,
      message: '历史记录已关闭，图片请下载到本地保存。',
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 400 });
  }
}
