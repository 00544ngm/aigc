import { NextRequest, NextResponse } from 'next/server';
import { createServerClient } from '@/lib/serverClient';
import { listImageProvidersForApi } from '@/lib/imageProviders';

export const dynamic = 'force-dynamic';

function splitModels(value?: string | null) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function getEnv(name: string) {
  return process.env[name] || '';
}

function createAdminClient() {
  return createServerClient();
}

async function getProfileFromToken(
  req: NextRequest,
  supabaseAdmin: ReturnType<typeof createAdminClient>
) {
  if (!supabaseAdmin) return null;

  const authHeader = req.headers.get('authorization') || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '';
  if (!token) return null;

  const {
    data: { user },
  } = await supabaseAdmin.auth.getUser(token);

  if (!user) return null;

  // 第一步：只读基础字段
  const { data: baseProfile } = await supabaseAdmin
    .from('profiles')
    .select('id,username,role,status,api_group_id')
    .eq('id', user.id)
    .maybeSingle();

  if (!baseProfile || baseProfile.status !== 'active') return null;

  // 第二步：容错读 Key 字段
  let keyData: any = {};
  try {
    const { data } = await supabaseAdmin
      .from('profiles')
      .select(
        'image_default_model,image_models,vision_default_model,vision_models,image_api_key,vision_api_key'
      )
      .eq('id', user.id)
      .maybeSingle();
    if (data) keyData = data;
  } catch {}

  return { ...baseProfile, ...keyData };
}

async function getGroup(req: NextRequest, profile: any) {
  const supabaseAdmin = createAdminClient();
  if (!supabaseAdmin) return null;

  if (profile?.api_group_id) {
    const { data } = await supabaseAdmin
      .from('api_groups')
      .select('*')
      .eq('id', profile.api_group_id)
      .maybeSingle();

    if (data && data.status !== 'disabled') return data as any;
  }

  const { data } = await supabaseAdmin
    .from('api_groups')
    .select('*')
    .eq('status', 'active')
    .order('created_at', { ascending: true })
    .limit(1)
    .maybeSingle();

  return data as any;
}

export async function GET(req: NextRequest) {
  const supabaseAdmin = createAdminClient();
  const profile = await getProfileFromToken(req, supabaseAdmin).catch(() => null);

  const fallbackImageModel = getEnv('IMAGE_MODEL') || 'gpt-image-2-all';
  const fallbackVisionModel = getEnv('VISION_MODEL') || 'gemini-3.1-pro-preview';

  // === 优先级：员工个人 → 接口分组 → .env ===
  let imageModel = fallbackImageModel;
  let visionModel = fallbackVisionModel;
  let imageModels: string[] = [];
  let visionModels: string[] = [];
  let groupName = '.env.local 兜底配置';
  let keySource: 'user' | 'group' | 'env' = 'env';

  // ① 员工个人
  if (profile?.image_api_key && profile?.image_default_model) {
    imageModel = profile.image_default_model;
    imageModels = splitModels(profile.image_models);
    if (!imageModels.length) imageModels = [imageModel];
    keySource = 'user';
    groupName = `员工 ${profile.username} 个人 Key`;
  }
  if (profile?.vision_api_key && profile?.vision_default_model) {
    visionModel = profile.vision_default_model;
    visionModels = splitModels(profile.vision_models);
    if (!visionModels.length) visionModels = [visionModel];
    keySource = keySource === 'user' ? 'user' : 'user';
    groupName = `员工 ${profile.username} 个人 Key`;
  }

  // ② 接口分组（个人没配的字段才走分组）
  if (!imageModels.length || !visionModels.length) {
    const group = profile ? await getGroup(req, profile).catch(() => null) : null;
    if (group) {
      if (!imageModels.length) {
        imageModel = group.image_default_model || imageModel;
        imageModels = splitModels(group.image_models);
        if (!imageModels.length) imageModels = [imageModel];
      }
      if (!visionModels.length) {
        visionModel = group.vision_default_model || visionModel;
        visionModels = splitModels(group.vision_models);
        if (!visionModels.length) visionModels = [visionModel];
      }
      if (keySource === 'env') {
        keySource = 'group';
        groupName = group.name;
      }
    }
  }

  // ③ .env 兜底
  if (!imageModels.length) {
    imageModels = splitModels(getEnv('IMAGE_MODELS'));
    if (!imageModels.length) imageModels = [imageModel];
  }
  if (!visionModels.length) {
    visionModels = splitModels(getEnv('VISION_MODELS'));
    if (!visionModels.length) visionModels = [visionModel];
  }

  // === 多供应商：把可选的出图供应商(openai / gemini)整理给前端下拉，前端据此「自由选择」===
  // 仅当 .env 配齐 GEMINI_API_KEY 时，gemini 才会出现在列表里；否则列表只有 openai 一项。
  const providers = listImageProvidersForApi({
    openaiModels: imageModels,
    openaiDefaultModel: imageModel,
    openaiLabel: `OpenAI / 中转（${groupName}）`,
    getEnv,
  });

  return NextResponse.json({
    imageModels,
    visionModels,
    defaultImageModel: imageModel,
    defaultVisionModel: visionModel,
    apiGroupId: null,
    apiGroupName: groupName,
    keySource,
    providers,
  });
}
