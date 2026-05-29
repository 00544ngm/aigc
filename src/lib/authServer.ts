import { NextRequest } from 'next/server';
import { getSupabaseAdmin } from './supabaseAdmin';

type Profile = {
  id: string;
  email: string;
  name: string | null;
  role: 'user' | 'leader' | 'admin';
  is_active: boolean;
  daily_limit: number;
};

export async function getServerUser(req: NextRequest): Promise<{ user: any; profile: Profile }> {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';

  if (!token) throw new Error('未登录或登录已过期，请重新登录。');

  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) throw new Error('登录验证失败，请重新登录。');

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('*')
    .eq('id', data.user.id)
    .single();

  if (profileError || !profile) throw new Error('未找到用户资料，请检查 profiles 表。');
  if (!profile.is_active) throw new Error('账号已被禁用，请联系管理员。');

  return { user: data.user, profile: profile as Profile };
}

export async function writeUsageLog(params: {
  userId?: string;
  userEmail?: string;
  module: string;
  model?: string;
  prompt?: string;
  imageCount?: number;
  status: 'success' | 'failed';
  errorMessage?: string;
  durationMs?: number;
  resultCount?: number;
}) {
  const supabase = getSupabaseAdmin();
  await supabase.from('usage_logs').insert({
    user_id: params.userId || null,
    user_email: params.userEmail || null,
    module: params.module,
    model: params.model || null,
    prompt: params.prompt || null,
    image_count: params.imageCount || 1,
    status: params.status,
    error_message: params.errorMessage || null,
    duration_ms: params.durationMs || null,
    result_count: params.resultCount || 0
  });
}
