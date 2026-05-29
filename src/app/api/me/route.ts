import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    if (!supabaseUrl || !serviceRoleKey) {
      return NextResponse.json(
        {
          error:
            '环境变量缺失：请检查 NEXT_PUBLIC_SUPABASE_URL 和 SUPABASE_SERVICE_ROLE_KEY',
        },
        { status: 500 }
      );
    }

    const authHeader = req.headers.get('authorization') || '';
    const accessToken = authHeader.startsWith('Bearer ')
      ? authHeader.slice(7)
      : '';

    if (!accessToken) {
      return NextResponse.json(
        {
          error: 'NO_ACCESS_TOKEN：前端没有把登录 token 传给 /api/me',
        },
        { status: 401 }
      );
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    });

    const {
      data: { user },
      error: userError,
    } = await supabaseAdmin.auth.getUser(accessToken);

    if (userError || !user) {
      return NextResponse.json(
        {
          error: userError?.message || 'INVALID_TOKEN：登录 token 无效',
        },
        { status: 401 }
      );
    }

    const { data: profile, error: profileError } = await supabaseAdmin
      .from('profiles')
      .select('id,email,full_name,role,status,created_at,updated_at')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      return NextResponse.json(
        {
          error: `读取 profiles 失败：${profileError.message}`,
        },
        { status: 500 }
      );
    }

    if (!profile) {
      return NextResponse.json(
        {
          error: `PROFILE_NOT_FOUND：profiles 表里没有当前账号 ${user.email}`,
        },
        { status: 404 }
      );
    }

    if (profile.status !== 'active') {
      return NextResponse.json(
        {
          error: `ACCOUNT_DISABLED：当前账号状态是 ${profile.status}`,
          profile,
        },
        { status: 403 }
      );
    }

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
      },
      profile,
    });
  } catch (err: any) {
    return NextResponse.json(
      {
        error: err?.message || String(err),
      },
      { status: 500 }
    );
  }
}  