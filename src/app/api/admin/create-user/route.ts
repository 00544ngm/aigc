import { NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';

export const dynamic = 'force-dynamic';

type UserRole = 'admin' | 'employee';
type UserStatus = 'active' | 'disabled';

function getEnv(name: string) {
  return process.env[name] || '';
}

function createAdminClient() {
  const supabaseUrl = getEnv('NEXT_PUBLIC_SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');

  if (!supabaseUrl || !serviceRoleKey) return null;

  return createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}

function getBearerToken(req: Request) {
  const auth = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  return auth.replace(/^Bearer\s+/i, '').trim();
}

function isValidEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

export async function POST(req: Request) {
  try {
    const supabaseAdmin = createAdminClient();

    if (!supabaseAdmin) {
      return NextResponse.json(
        { error: '.env.local 缺少 NEXT_PUBLIC_SUPABASE_URL 或 SUPABASE_SERVICE_ROLE_KEY，不能在后台创建账号。' },
        { status: 500 }
      );
    }

    const token = getBearerToken(req);

    if (!token) {
      return NextResponse.json({ error: '未登录或登录 token 为空。' }, { status: 401 });
    }

    const { data: authUserData, error: authUserError } = await supabaseAdmin.auth.getUser(token);

    if (authUserError || !authUserData?.user) {
      return NextResponse.json({ error: '登录状态已失效，请重新登录。' }, { status: 401 });
    }

    const { data: adminProfile, error: adminProfileError } = await supabaseAdmin
      .from('profiles')
      .select('id,email,role,status')
      .eq('id', authUserData.user.id)
      .single();

    if (adminProfileError || !adminProfile) {
      return NextResponse.json({ error: '没有读取到当前管理员资料。' }, { status: 403 });
    }

    if (adminProfile.role !== 'admin' || adminProfile.status !== 'active') {
      return NextResponse.json({ error: '当前账号不是 active admin，不能新增员工。' }, { status: 403 });
    }

    const body = await req.json().catch(() => ({}));
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '').trim();
    const fullName = String(body.fullName || '').trim();
    const role = (body.role === 'admin' ? 'admin' : 'employee') as UserRole;
    const status = (body.status === 'disabled' ? 'disabled' : 'active') as UserStatus;
    const apiGroupId = String(body.apiGroupId || '').trim() || null;

    if (!email || !isValidEmail(email)) {
      return NextResponse.json({ error: '员工邮箱格式不正确。' }, { status: 400 });
    }

    if (!password || password.length < 6) {
      return NextResponse.json({ error: '员工密码至少需要 6 位。' }, { status: 400 });
    }

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName,
      },
    });

    if (createError || !created?.user) {
      const msg = createError?.message || 'Supabase Auth 创建用户失败。';
      return NextResponse.json(
        {
          error: msg.includes('already') || msg.includes('registered') || msg.includes('exists')
            ? '这个邮箱已经存在。请换邮箱，或直接在员工列表里修改该账号角色和状态。'
            : msg,
        },
        { status: 400 }
      );
    }

    const now = new Date().toISOString();

    const { error: profileError } = await supabaseAdmin.from('profiles').upsert(
      {
        id: created.user.id,
        email,
        full_name: fullName || null,
        role,
        status,
        created_at: created.user.created_at || now,
        updated_at: now,
        api_group_id: apiGroupId,
      },
      { onConflict: 'id' }
    );

    if (profileError) {
      return NextResponse.json({ error: `Auth 用户已创建，但写入 profiles 失败：${profileError.message}` }, { status: 500 });
    }

    return NextResponse.json({
      ok: true,
      message: `已新增账号：${email}，角色：${role}，状态：${status}`,
      user: {
        id: created.user.id,
        email,
        fullName,
        role,
        status,
        apiGroupId,
      },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || String(err) }, { status: 500 });
  }
}
