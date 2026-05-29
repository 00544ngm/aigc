import { NextRequest, NextResponse } from 'next/server';
import { getServerUser } from '@/lib/authServer';
import { getSupabaseAdmin } from '@/lib/supabaseAdmin';
import { cleanupOldUsageLogs, USAGE_LOG_RETENTION_HOURS } from '@/lib/usageLogs';

export async function GET(req: NextRequest) {
  try {
    const { user, profile } = await getServerUser(req);
    const supabase = getSupabaseAdmin();
    await cleanupOldUsageLogs(supabase);

    const cutoff = new Date(Date.now() - USAGE_LOG_RETENTION_HOURS * 60 * 60 * 1000).toISOString();
    let query = supabase
      .from('usage_logs')
      .select('id,user_id,email,action,model,image_count,api_group_id,api_group_name,attempt_count,metadata,created_at')
      .gte('created_at', cutoff)
      .order('created_at', { ascending: false })
      .limit(300);
    if (profile.role !== 'admin') query = query.eq('user_id', user.id);
    const { data, error } = await query;
    if (error) throw error;
    return NextResponse.json({ logs: data || [] });
  } catch (err: any) {
    return NextResponse.json({ error: err.message || '加载记录失败' }, { status: 400 });
  }
}
