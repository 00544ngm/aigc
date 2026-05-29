'use client';

import React, { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabaseClient';
import { useSessionGuard } from '@/components/useSessionGuard';

type UsageLog = {
  id: string;
  user_id: string | null;
  email: string | null;
  action: string | null;
  model: string | null;
  image_count: number | null;
  metadata: any;
  api_group_id?: string | null;
  api_group_name?: string | null;
  attempt_count?: number | null;
  created_at: string;
};

type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  role: 'admin' | 'employee';
  status: 'active' | 'disabled';
  api_group_id?: string | null;
  // 员工独立 Key（来自 sanhe_per_user_keys.sql）
  image_base_url?: string | null;
  image_api_key?: string | null;
  image_default_model?: string | null;
  image_models?: string | null;
  vision_base_url?: string | null;
  vision_api_key?: string | null;
  vision_default_model?: string | null;
  vision_models?: string | null;
  api_note?: string | null;
  created_at: string;
  updated_at: string;
};

type ApiGroup = {
  id?: string;
  name: string;
  status: 'active' | 'disabled';
  image_base_url: string;
  image_api_key: string;
  image_default_model: string;
  image_models: string;
  image_size: string;
  image_note: string;
  vision_base_url: string;
  vision_api_key: string;
  vision_default_model: string;
  vision_models: string;
  vision_note: string;
  created_at?: string;
  updated_at?: string;
};

type EmployeeKeyForm = {
  api_note: string;
  image_base_url: string;
  image_api_key: string;
  image_default_model: string;
  image_models: string;
  vision_base_url: string;
  vision_api_key: string;
  vision_default_model: string;
  vision_models: string;
};

type AdminPanel = 'dashboard' | 'accounts' | 'groups' | 'crossBorder' | 'usage';

type CrossBorderTemplate = {
  id?: string;
  name: string;
  status: 'active' | 'disabled';
  prompt_template: string;
  negative_prompt: string;
  default_image_count: number;
  default_image_ratio: string;
  default_image_size: string;
  sort_order: number;
  created_at?: string;
  updated_at?: string;
};

function emptyGroup(): ApiGroup {
  return {
    name: '三合内部接口',
    status: 'active',
    image_base_url: 'https://yunwu.ai/v1',
    image_api_key: '',
    image_default_model: 'gpt-image-2-all',
    image_models: 'gpt-image-2-all,gpt-image-2',
    image_size: '1024x1024',
    image_note: '图片生成模型：用于图生图、批量定向、局部修改。',
    vision_base_url: 'https://yunwu.ai/v1',
    vision_api_key: '',
    vision_default_model: 'gemini-3.1-pro-preview',
    vision_models: 'gemini-3.1-pro-preview,gemini-3-flash-preview,gemini-3.1-flash-lite-preview',
    vision_note: '文字/识图模型：用于反推提示词、图片分析。',
  };
}

function emptyCrossBorderTemplate(): CrossBorderTemplate {
  return {
    name: '跨境商品图通用模板',
    status: 'active',
    prompt_template:
      '你是资深跨境电商图片策划师和 AI 生图提示词工程师。请根据上传的产品图，生成一段可以直接用于 AI 生图的中文提示词。要求：1. 严格保留产品主体的形状、结构、颜色、材质、品牌标识和比例；2. 适合 Amazon、Walmart、Shopify 等跨境平台商品图；3. 强化电商转化，包括干净构图、专业灯光、清晰卖点、真实质感；4. 可以优化背景、场景、道具、光照、构图，但不能改变产品本身；5. 输出最终生图指令，不要解释过程。',
    negative_prompt:
      '禁止改变产品主体结构、颜色、材质、比例；禁止添加未出现的品牌 Logo、水印、文字乱码、人脸、模特、版权角色、卡通风、低清晰度、畸变、脏乱背景。',
    default_image_count: 1,
    default_image_ratio: '1:1',
    default_image_size: '1024x1024',
    sort_order: 10,
  };
}

function toFormGroup(group: any): ApiGroup {
  return {
    id: group?.id || undefined,
    name: group?.name || '',
    status: group?.status === 'disabled' ? 'disabled' : 'active',
    image_base_url: group?.image_base_url || '',
    image_api_key: group?.image_api_key || '',
    image_default_model: group?.image_default_model || '',
    image_models: group?.image_models || '',
    image_size: group?.image_size || '1024x1024',
    image_note: group?.image_note || '',
    vision_base_url: group?.vision_base_url || '',
    vision_api_key: group?.vision_api_key || '',
    vision_default_model: group?.vision_default_model || '',
    vision_models: group?.vision_models || '',
    vision_note: group?.vision_note || '',
    created_at: group?.created_at,
    updated_at: group?.updated_at,
  };
}

function toFormCrossBorderTemplate(template: any): CrossBorderTemplate {
  return {
    id: template?.id || undefined,
    name: template?.name || '',
    status: template?.status === 'disabled' ? 'disabled' : 'active',
    prompt_template: template?.prompt_template || '',
    negative_prompt: template?.negative_prompt || '',
    default_image_count: Number(template?.default_image_count || 1),
    default_image_ratio: template?.default_image_ratio || '1:1',
    default_image_size: template?.default_image_size || '1024x1024',
    sort_order: Number(template?.sort_order || 100),
    created_at: template?.created_at,
    updated_at: template?.updated_at,
  };
}

function groupPayload(group: ApiGroup) {
  return {
    id: group.id,
    name: group.name,
    status: group.status,
    imageBaseUrl: group.image_base_url,
    imageApiKey: group.image_api_key,
    imageDefaultModel: group.image_default_model,
    imageModels: group.image_models,
    imageSize: group.image_size,
    imageNote: group.image_note,
    visionBaseUrl: group.vision_base_url,
    visionApiKey: group.vision_api_key,
    visionDefaultModel: group.vision_default_model,
    visionModels: group.vision_models,
    visionNote: group.vision_note,
  };
}

function crossBorderTemplatePayload(template: CrossBorderTemplate) {
  return {
    id: template.id,
    name: template.name,
    status: template.status,
    promptTemplate: template.prompt_template,
    negativePrompt: template.negative_prompt,
    defaultImageCount: template.default_image_count,
    defaultImageRatio: template.default_image_ratio,
    defaultImageSize: template.default_image_size,
    sortOrder: template.sort_order,
  };
}

function emptyKeyForm(profile?: Profile): EmployeeKeyForm {
  return {
    api_note: profile?.api_note || '',
    image_base_url: profile?.image_base_url || '',
    image_api_key: profile?.image_api_key || '',
    image_default_model: profile?.image_default_model || '',
    image_models: profile?.image_models || '',
    vision_base_url: profile?.vision_base_url || '',
    vision_api_key: profile?.vision_api_key || '',
    vision_default_model: profile?.vision_default_model || '',
    vision_models: profile?.vision_models || '',
  };
}

function maskKey(key?: string | null) {
  if (!key) return '未配置';
  const trimmed = String(key).trim();
  if (trimmed.length < 10) return `${trimmed.slice(0, 3)}***`;
  return `${trimmed.slice(0, 6)}***${trimmed.slice(-4)}`;
}

export default function AdminPage() {
  const router = useRouter();
  const { ready, token, profile, error: sessionError } = useSessionGuard();

  const [logs, setLogs] = useState<UsageLog[]>([]);
  const [users, setUsers] = useState<Profile[]>([]);
  const [groups, setGroups] = useState<ApiGroup[]>([]);
  const [crossBorderTemplates, setCrossBorderTemplates] = useState<CrossBorderTemplate[]>([]);
  const [activePanel, setActivePanel] = useState<AdminPanel>('dashboard');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const [editingGroup, setEditingGroup] = useState<ApiGroup>(() => emptyGroup());
  const [savingCrossBorderTemplate, setSavingCrossBorderTemplate] = useState(false);
  const [editingCrossBorderTemplate, setEditingCrossBorderTemplate] = useState<CrossBorderTemplate>(() =>
    emptyCrossBorderTemplate()
  );
  const [creatingUser, setCreatingUser] = useState(false);
  const [expandedKeyUserId, setExpandedKeyUserId] = useState<string | null>(null);
  const [keyForm, setKeyForm] = useState<EmployeeKeyForm>(emptyKeyForm());
  const [savingKey, setSavingKey] = useState(false);
  const [createUserForm, setCreateUserForm] = useState({
    email: '',
    password: '',
    fullName: '',
    role: 'employee' as 'admin' | 'employee',
    status: 'active' as 'active' | 'disabled',
    apiGroupId: '',
  });

  const groupMap = useMemo(() => {
    const map = new Map<string, ApiGroup>();
    groups.forEach((group) => {
      if (group.id) map.set(group.id, group);
    });
    return map;
  }, [groups]);

  const totalImages = useMemo(() => logs.reduce((sum, item) => sum + Number(item.image_count || 0), 0), [logs]);
  const activeUsers = useMemo(() => users.filter((item) => item.status === 'active').length, [users]);
  const todayLogs = useMemo(() => {
    const today = new Date().toISOString().slice(0, 10);
    return logs.filter((item) => item.created_at?.slice(0, 10) === today).length;
  }, [logs]);
  const activeGroups = useMemo(() => groups.filter((item) => item.status === 'active').length, [groups]);
  const unboundCount = useMemo(
    () => users.filter((u) => !u.image_api_key && !u.api_group_id).length,
    [users]
  );

  async function loadAdminData() {
    try {
      setLoading(true);
      setMessage('');

      // 拉员工列表：先尝试完整 select（含 Key 字段），失败则降级到基础字段
      let userData: Profile[] = [];
      const fullSelect =
        'id,email,full_name,role,status,api_group_id,image_base_url,image_api_key,image_default_model,image_models,vision_base_url,vision_api_key,vision_default_model,vision_models,api_note,created_at,updated_at';
      const baseSelect = 'id,email,full_name,role,status,api_group_id,created_at,updated_at';

      const fullTry = await supabase.from('profiles').select(fullSelect).order('created_at', { ascending: false });

      if (fullTry.error) {
        // Key 字段不存在 → 降级
        const fallback = await supabase.from('profiles').select(baseSelect).order('created_at', { ascending: false });
        if (fallback.error) {
          throw new Error(`读取员工账号失败：${fallback.error.message}`);
        }
        userData = (fallback.data || []) as Profile[];
        setMessage(
          '⚠ profiles 表缺少员工独立 Key 字段。请到 Supabase SQL Editor 运行 supabase/sanhe_per_user_keys.sql 后刷新（不跑也能用，只是无法用员工独立 Key）。'
        );
      } else {
        userData = (fullTry.data || []) as Profile[];
      }

      setUsers(userData);
    } catch (err: any) {
      setMessage(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  async function loadApiGroups() {
    if (!token) return;

    try {
      const res = await fetch('/api/admin/api-groups', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `读取接口组失败，HTTP ${res.status}`);

      const nextGroups = (json.groups || []).map(toFormGroup);
      setGroups(nextGroups);

      if (!editingGroup.id && nextGroups.length > 0) {
        setEditingGroup(toFormGroup(nextGroups[0]));
      }
    } catch (err: any) {
      setMessage(`接口组读取失败：${err?.message || String(err)}`);
    }
  }

  async function loadCrossBorderTemplates() {
    if (!token) return;

    try {
      const res = await fetch('/api/cross-border/templates?all=1', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `读取跨境模板失败，HTTP ${res.status}`);

      const nextTemplates = (json.templates || []).map(toFormCrossBorderTemplate);
      setCrossBorderTemplates(nextTemplates);

      if (!editingCrossBorderTemplate.id && nextTemplates.length > 0) {
        setEditingCrossBorderTemplate(toFormCrossBorderTemplate(nextTemplates[0]));
      }

      if (json.warning) setMessage(json.warning);
    } catch (err: any) {
      setMessage(`跨境模板读取失败：${err?.message || String(err)}`);
    }
  }

  // 使用记录独立异步加载：不阻塞后台主功能（账号/接口组/模板）。
  // usage_logs 已加 created_at 索引，查询很快；即使慢也只影响"最近使用记录"这一块，不卡住整个后台。
  async function loadLogs() {
    try {
      let logData: any[] = [];
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const { data: logsTry, error: logError } = await supabase
        .from('usage_logs')
        .select(
          'id,user_id,email,action,model,image_count,api_group_id,api_group_name,attempt_count,metadata,created_at'
        )
        .gte('created_at', cutoff)
        .order('created_at', { ascending: false })
        .limit(100);

      if (logError) {
        // attempt_count 字段可能不存在，降级 select
        const fallback = await supabase
          .from('usage_logs')
          .select(
            'id,user_id,email,action,model,image_count,api_group_id,api_group_name,created_at'
          )
          .gte('created_at', cutoff)
          .order('created_at', { ascending: false })
          .limit(100);
        if (!fallback.error) logData = fallback.data || [];
      } else {
        logData = logsTry || [];
      }
      setLogs(logData as UsageLog[]);
    } catch {
      // 使用记录加载失败不影响后台主功能，静默处理
    }
  }

  async function reloadAll() {
    await Promise.all([loadAdminData(), loadApiGroups(), loadCrossBorderTemplates()]);
  }

  useEffect(() => {
    if (!ready || sessionError || !profile) return;
    if (profile.role !== 'admin') {
      setMessage('当前账号不是 admin，没有后台权限。');
      return;
    }
    reloadAll();
    // 使用记录独立异步加载，不阻塞主功能（账号/接口组/模板先可用）
    loadLogs();
  }, [ready, sessionError, profile, token]);

  async function saveApiGroup() {
    if (!token) {
      setMessage('登录 token 为空，请退出后重新登录。');
      return;
    }

    try {
      setSavingGroup(true);
      setMessage('正在保存接口组...');

      const res = await fetch('/api/admin/api-groups', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(groupPayload(editingGroup)),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `保存接口组失败，HTTP ${res.status}`);

      setMessage(json?.message || '接口组已保存。');
      setEditingGroup(toFormGroup(json.group));
      await loadApiGroups();
    } catch (err: any) {
      setMessage(`保存接口组失败：${err?.message || String(err)}`);
    } finally {
      setSavingGroup(false);
    }
  }

  async function disableApiGroup(groupId?: string) {
    if (!token || !groupId) return;
    if (!window.confirm('确定禁用这个接口组吗？已绑定账号建议先切换到其他接口组。')) return;

    try {
      const res = await fetch(`/api/admin/api-groups?id=${encodeURIComponent(groupId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `禁用接口组失败，HTTP ${res.status}`);
      setMessage(json?.message || '接口组已禁用。');
      await loadApiGroups();
    } catch (err: any) {
      setMessage(`禁用接口组失败：${err?.message || String(err)}`);
    }
  }

  async function saveCrossBorderTemplate() {
    if (!token) {
      setMessage('登录 token 为空，请退出后重新登录。');
      return;
    }

    try {
      setSavingCrossBorderTemplate(true);
      setMessage('正在保存跨境图片模板...');

      const res = await fetch('/api/cross-border/templates', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify(crossBorderTemplatePayload(editingCrossBorderTemplate)),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `保存跨境模板失败，HTTP ${res.status}`);

      setMessage(json?.message || '跨境模板已保存。');
      setEditingCrossBorderTemplate(toFormCrossBorderTemplate(json.template));
      await loadCrossBorderTemplates();
    } catch (err: any) {
      setMessage(`保存跨境模板失败：${err?.message || String(err)}`);
    } finally {
      setSavingCrossBorderTemplate(false);
    }
  }

  async function disableCrossBorderTemplate(templateId?: string) {
    if (!token || !templateId) return;
    if (!window.confirm('确定禁用这个跨境图片模板吗？前台将不再显示它。')) return;

    try {
      const res = await fetch(`/api/cross-border/templates?id=${encodeURIComponent(templateId)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `禁用跨境模板失败，HTTP ${res.status}`);
      setMessage(json?.message || '跨境模板已禁用。');
      await loadCrossBorderTemplates();
    } catch (err: any) {
      setMessage(`禁用跨境模板失败：${err?.message || String(err)}`);
    }
  }

  async function updateProfile(user: Profile, patch: any) {
    if (!token) return;

    try {
      setMessage('正在更新账号...');
      const res = await fetch('/api/admin/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: user.id, ...patch }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `更新账号失败，HTTP ${res.status}`);
      setMessage(json?.message || '账号已更新。');
      await loadAdminData();
    } catch (err: any) {
      setMessage(`更新账号失败：${err?.message || String(err)}`);
    }
  }

  function openKeyEditor(user: Profile) {
    setExpandedKeyUserId(user.id);
    setKeyForm(emptyKeyForm(user));
  }

  function closeKeyEditor() {
    setExpandedKeyUserId(null);
    setKeyForm(emptyKeyForm());
  }

  async function saveEmployeeKeys(user: Profile) {
    if (!token) return;

    try {
      setSavingKey(true);
      setMessage('正在保存员工 API Key...');

      const res = await fetch('/api/admin/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: user.id,
          apiNote: keyForm.api_note,
          imageBaseUrl: keyForm.image_base_url,
          imageApiKey: keyForm.image_api_key,
          imageDefaultModel: keyForm.image_default_model,
          imageModels: keyForm.image_models,
          visionBaseUrl: keyForm.vision_base_url,
          visionApiKey: keyForm.vision_api_key,
          visionDefaultModel: keyForm.vision_default_model,
          visionModels: keyForm.vision_models,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `保存员工 Key 失败，HTTP ${res.status}`);

      if (json.warning) {
        setMessage(`✅ ${json.message || '已保存'}\n${json.warning}`);
        window.alert(`⚠️ 已保存部分字段，但有警告：\n\n${json.warning}\n\n👉 请到 Supabase Dashboard → SQL Editor 跑 supabase/sanhe_per_user_keys.sql 解决。`);
      } else {
        setMessage(`✅ 员工 ${user.email} 的 API Key 已保存。`);
      }
      await loadAdminData();
      closeKeyEditor();
    } catch (err: any) {
      const msg = `保存员工 Key 失败：${err?.message || String(err)}`;
      setMessage(msg);
      // 同时 alert 让用户立刻看到
      window.alert(msg);
    } finally {
      setSavingKey(false);
    }
  }

  async function clearEmployeeKeys(user: Profile) {
    if (!token) return;
    if (
      !window.confirm(
        `确定清空 ${user.email} 的独立 API Key 吗？清空后该员工将退回到接口分组或 .env 配置。`
      )
    )
      return;

    try {
      setMessage('正在清空员工 API Key...');
      const res = await fetch('/api/admin/update-profile', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: user.id,
          imageBaseUrl: '',
          imageApiKey: '',
          imageDefaultModel: '',
          imageModels: '',
          visionBaseUrl: '',
          visionApiKey: '',
          visionDefaultModel: '',
          visionModels: '',
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `清空员工 Key 失败，HTTP ${res.status}`);

      setMessage(`员工 ${user.email} 的独立 API Key 已清空。`);
      await loadAdminData();
      closeKeyEditor();
    } catch (err: any) {
      setMessage(`清空员工 Key 失败：${err?.message || String(err)}`);
    }
  }

  async function createEmployeeAccount() {
    if (!token) return;

    const email = createUserForm.email.trim().toLowerCase();
    const password = createUserForm.password.trim();

    if (!email) {
      setMessage('请填写员工邮箱。');
      return;
    }

    if (!password || password.length < 6) {
      setMessage('请填写至少 6 位密码。');
      return;
    }

    try {
      setCreatingUser(true);
      setMessage('正在创建账号...');

      const res = await fetch('/api/admin/create-user', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          email,
          password,
          fullName: createUserForm.fullName,
          role: createUserForm.role,
          status: createUserForm.status,
          apiGroupId: createUserForm.apiGroupId || null,
        }),
      });

      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `新增员工失败，HTTP ${res.status}`);

      setCreateUserForm({
        email: '',
        password: '',
        fullName: '',
        role: 'employee',
        status: 'active',
        apiGroupId: '',
      });
      setMessage(json?.message || '员工账号已创建。创建完成后请到下方列表为该员工配置 API Key。');
      await loadAdminData();
      setActivePanel('accounts');
    } catch (err: any) {
      setMessage(`新增员工失败：${err?.message || String(err)}`);
    } finally {
      setCreatingUser(false);
    }
  }

  if (!ready) {
    return <BasicPage title="SANHE 后台加载中..." text="正在读取登录状态和管理员权限。" />;
  }

  if (sessionError) {
    return (
      <BasicPage
        title="SANHE 后台加载失败"
        text={sessionError}
        actionText="返回登录页"
        onAction={() => router.push('/login')}
      />
    );
  }

  if (!profile || profile.role !== 'admin') {
    return (
      <BasicPage
        title="无后台权限"
        text="当前账号不是 admin，不能访问后台。"
        actionText="返回工作台"
        onAction={() => router.push('/workspace')}
      />
    );
  }

  return (
    <main className="page" style={styles.page}>
      <header style={styles.header} className="card">
        <div>
          <div style={styles.brandRow}>
            <span className="logo-dot" />
            <span style={styles.brand}>SANHE</span>
            <span className="badge">后台管理</span>
          </div>
          <h1 style={styles.title}>三合跨境内部做图系统 · 后台</h1>
          <p style={styles.text}>
            当前管理员：{profile.email} ｜ 状态：{profile.status}
          </p>
        </div>
        <div style={styles.headerActions}>
          <button
            className={activePanel === 'dashboard' ? 'btn small' : 'btn secondary small'}
            onClick={() => setActivePanel('dashboard')}
          >
            📊 数据后台
          </button>
          <button
            className={activePanel === 'accounts' ? 'btn small' : 'btn secondary small'}
            onClick={() => setActivePanel('accounts')}
          >
            👥 账号管理
          </button>
          <button
            className={activePanel === 'groups' ? 'btn small' : 'btn secondary small'}
            onClick={() => setActivePanel('groups')}
          >
            🔗 接口分组
          </button>
          <button
            className={activePanel === 'crossBorder' ? 'btn small' : 'btn secondary small'}
            onClick={() => setActivePanel('crossBorder')}
          >
            🛒 跨境模板
          </button>
          <button
            className={activePanel === 'usage' ? 'btn small' : 'btn secondary small'}
            onClick={() => setActivePanel('usage')}
          >
            📋 使用记录
          </button>
          <button className="btn secondary small" onClick={() => router.push('/workspace')}>
            🎨 工作台
          </button>
          <button className="btn small" onClick={reloadAll}>
            {loading ? '⏳ 刷新中...' : '🔄 刷新数据'}
          </button>
        </div>
      </header>

      <div style={{ padding: 24 }}>
        {message ? <div style={styles.noticeCard}>{message}</div> : null}

        <section style={styles.statsGrid}>
          <StatCard label="员工账号数" value={users.length} />
          <StatCard label="启用账号数" value={activeUsers} />
          <StatCard label="独立 Key 账号" value={users.filter((u) => u.image_api_key).length} />
          <StatCard label="接口组数量" value={groups.length} />
          <StatCard label="跨境模板数" value={crossBorderTemplates.length} />
          <StatCard label="累计生成张数" value={totalImages} />
          <StatCard label="今日操作数" value={todayLogs} />
        </section>

        {activePanel === 'dashboard' ? (
          <Dashboard
            users={users}
            logs={logs}
            groups={groups}
            groupMap={groupMap}
            onPanel={setActivePanel}
            unboundCount={unboundCount}
            crossBorderTemplateCount={crossBorderTemplates.length}
          />
        ) : null}

        {activePanel === 'accounts' ? (
          <AccountsPanel
            users={users}
            groups={groups}
            groupMap={groupMap}
            form={createUserForm}
            creating={creatingUser}
            setForm={setCreateUserForm}
            onCreate={createEmployeeAccount}
            onUpdate={updateProfile}
            expandedKeyUserId={expandedKeyUserId}
            keyForm={keyForm}
            setKeyForm={setKeyForm}
            savingKey={savingKey}
            openKeyEditor={openKeyEditor}
            closeKeyEditor={closeKeyEditor}
            onSaveKey={saveEmployeeKeys}
            onClearKey={clearEmployeeKeys}
            token={token}
          />
        ) : null}

        {activePanel === 'groups' ? (
          <ApiGroupsPanel
            groups={groups}
            editing={editingGroup}
            saving={savingGroup}
            onEdit={(group) => setEditingGroup(toFormGroup(group))}
            onNew={() => setEditingGroup(emptyGroup())}
            onPatch={(patch) => setEditingGroup((item) => ({ ...item, ...patch }))}
            onSave={saveApiGroup}
            onDisable={disableApiGroup}
          />
        ) : null}

        {activePanel === 'crossBorder' ? (
          <CrossBorderTemplatesPanel
            templates={crossBorderTemplates}
            editing={editingCrossBorderTemplate}
            saving={savingCrossBorderTemplate}
            onEdit={(template) => setEditingCrossBorderTemplate(toFormCrossBorderTemplate(template))}
            onNew={() => setEditingCrossBorderTemplate(emptyCrossBorderTemplate())}
            onPatch={(patch) => setEditingCrossBorderTemplate((item) => ({ ...item, ...patch }))}
            onSave={saveCrossBorderTemplate}
            onDisable={disableCrossBorderTemplate}
          />
        ) : null}

        {activePanel === 'usage' ? <UsagePanel logs={logs} /> : null}
      </div>
    </main>
  );
}

function BasicPage({
  title,
  text,
  actionText,
  onAction,
}: {
  title: string;
  text: string;
  actionText?: string;
  onAction?: () => void;
}) {
  return (
    <main className="page" style={styles.page}>
      <section className="card" style={styles.card}>
        <h1 style={styles.title}>{title}</h1>
        <p className="error">{text}</p>
        {actionText ? (
          <button className="btn" onClick={onAction}>
            {actionText}
          </button>
        ) : null}
      </section>
    </main>
  );
}

function StatCard({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="card" style={styles.statCard}>
      <div style={styles.statLabel}>{label}</div>
      <div style={styles.statValue}>{value}</div>
    </div>
  );
}

function Dashboard({
  users,
  logs,
  groups,
  groupMap,
  onPanel,
  unboundCount,
  crossBorderTemplateCount,
}: {
  users: Profile[];
  logs: UsageLog[];
  groups: ApiGroup[];
  groupMap: Map<string, ApiGroup>;
  onPanel: (value: AdminPanel) => void;
  unboundCount: number;
  crossBorderTemplateCount: number;
}) {
  const recentLogs = logs.slice(0, 8);

  return (
    <>
      <section className="card" style={styles.section}>
        <div style={styles.sectionHeader}>
          <div>
            <h2 style={styles.sectionTitle}>后台概览</h2>
            <p style={styles.text}>
              员工可单独配置 API Key（推荐），也可绑定接口分组共享 Key。优先级：员工个人 Key &gt; 接口分组 &gt; .env 兜底。
            </p>
          </div>
          <div style={styles.headerActions}>
            <button className="btn secondary small" onClick={() => onPanel('accounts')}>
              👥 账号管理
            </button>
            <button className="btn small" onClick={() => onPanel('groups')}>
              🔗 管理接口组
            </button>
            <button className="btn secondary small" onClick={() => onPanel('crossBorder')}>
              🛒 跨境模板
            </button>
          </div>
        </div>
        <div style={styles.miniGrid}>
          <div style={styles.noticeCard}>
            未配置独立 Key 且未绑定分组的账号：{unboundCount} 个。这些账号会回退到第一个 active 接口组或 .env.local。
          </div>
          <div style={styles.noticeCard}>
            当前接口组：
            {groups.map((item) => `${item.name}(${item.status})`).join(' / ') || '暂无，请先新增接口组'}
          </div>
          <div style={styles.noticeCard}>
            跨境图片专区模板：{crossBorderTemplateCount} 个。前台会读取 active 模板，员工上传图片后按模板生成指令并一键生图。
          </div>
        </div>
      </section>

      <section className="card" style={styles.section}>
        <div style={styles.sectionHeader}>
          <h2 style={styles.sectionTitle}>最近使用记录</h2>
          <button className="btn secondary small" onClick={() => onPanel('usage')}>
            📋 查看全部
          </button>
        </div>
        <UsageTable logs={recentLogs} />
      </section>
    </>
  );
}

function AccountsPanel({
  users,
  groups,
  groupMap,
  form,
  creating,
  setForm,
  onCreate,
  onUpdate,
  expandedKeyUserId,
  keyForm,
  setKeyForm,
  savingKey,
  openKeyEditor,
  closeKeyEditor,
  onSaveKey,
  onClearKey,
  token,
}: {
  users: Profile[];
  groups: ApiGroup[];
  groupMap: Map<string, ApiGroup>;
  form: any;
  creating: boolean;
  setForm: (value: any) => void;
  onCreate: () => void;
  onUpdate: (user: Profile, patch: any) => void;
  expandedKeyUserId: string | null;
  keyForm: EmployeeKeyForm;
  setKeyForm: (value: EmployeeKeyForm) => void;
  savingKey: boolean;
  openKeyEditor: (user: Profile) => void;
  closeKeyEditor: () => void;
  onSaveKey: (user: Profile) => void;
  onClearKey: (user: Profile) => void;
  token: string | null;
}) {
  return (
    <>
      <section className="card" style={styles.section}>
        <h2 style={styles.sectionTitle}>新增员工 / 朋友账号</h2>
        <p style={styles.text}>
          创建后请到下方列表为该员工分配独立 API Key（推荐）。每个员工独立 Key，互不抢限流。
        </p>
        <div style={styles.createGrid}>
          <Field label="邮箱">
            <input className="input" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="friend001@qq.com" />
          </Field>
          <Field label="初始密码">
            <input className="input" type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="至少 6 位" />
          </Field>
          <Field label="姓名 / 备注">
            <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} placeholder="朋友A / 员工A" />
          </Field>
          <Field label="角色">
            <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
              <option value="employee">employee</option>
              <option value="admin">admin</option>
            </select>
          </Field>
          <Field label="状态">
            <select className="select" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
              <option value="active">active</option>
              <option value="disabled">disabled</option>
            </select>
          </Field>
          <Field label="绑定接口组（可选）">
            <GroupSelect value={form.apiGroupId} groups={groups} onChange={(value) => setForm({ ...form, apiGroupId: value })} />
          </Field>
          <div style={styles.createActionBox}>
            <button className="btn" onClick={onCreate} disabled={creating}>
              {creating ? '⏳ 创建中...' : '➕ 创建员工账号'}
            </button>
          </div>
        </div>
      </section>

      <section className="card" style={styles.section}>
        <div style={styles.sectionHeader}>
          <h2 style={styles.sectionTitle}>员工账号</h2>
          <span style={styles.text}>{users.length} 个账号</span>
        </div>
        <div style={styles.tableWrap}>
          <table className="table">
            <thead>
              <tr>
                <th>邮箱</th>
                <th>姓名</th>
                <th>角色 / 状态</th>
                <th>独立 API Key</th>
                <th>绑定接口组</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <React.Fragment key={user.id}>
                  <tr>
                    <td>{user.email}</td>
                    <td>{user.full_name || '-'}</td>
                    <td>
                      <div style={styles.badgeRow}>
                        <span style={user.role === 'admin' ? styles.adminBadge : styles.employeeBadge}>{user.role}</span>
                        <span style={user.status === 'active' ? styles.activeBadge : styles.disabledBadge}>{user.status}</span>
                      </div>
                    </td>
                    <td>
                      <div style={styles.keyInfo}>
                        <div style={user.image_api_key ? styles.keyConfigured : styles.keyMissing}>
                          图片：{maskKey(user.image_api_key)}
                        </div>
                        <div style={user.vision_api_key ? styles.keyConfigured : styles.keyMissing}>
                          反推：{maskKey(user.vision_api_key)}
                        </div>
                        {user.api_note ? (
                          <div style={styles.keyNote} title={user.api_note}>📝 {user.api_note}</div>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <GroupSelect
                        value={user.api_group_id || ''}
                        groups={groups}
                        onChange={(value) => onUpdate(user, { apiGroupId: value || null })}
                      />
                      <div style={{ ...styles.text, marginTop: 6 }}>
                        {user.image_api_key
                          ? '✓ 使用员工独立 Key'
                          : user.api_group_id
                          ? `→ ${groupMap.get(user.api_group_id)?.name || '接口组不存在'}`
                          : '→ 默认接口组 / .env'}
                      </div>
                    </td>
                    <td>
                      <div style={styles.actionRow}>
                        <button className="btn small" onClick={() => openKeyEditor(user)}>
                          {user.image_api_key || user.vision_api_key ? '🔑 编辑 Key' : '🔑 配置 Key'}
                        </button>
                        <button
                          className="btn secondary small"
                          onClick={() => onUpdate(user, { status: user.status === 'active' ? 'disabled' : 'active' })}
                        >
                          {user.status === 'active' ? '🚫 禁用' : '✅ 启用'}
                        </button>
                        <button
                          className="btn secondary small"
                          onClick={() => onUpdate(user, { role: user.role === 'admin' ? 'employee' : 'admin' })}
                        >
                          {user.role === 'admin' ? '👤 设为员工' : '👑 设为管理员'}
                        </button>
                      </div>
                    </td>
                  </tr>
                  {expandedKeyUserId === user.id ? (
                    <tr>
                      <td colSpan={6} style={styles.keyEditorCell}>
                        <EmployeeKeyEditor
                          user={user}
                          form={keyForm}
                          setForm={setKeyForm}
                          saving={savingKey}
                          onSave={() => onSaveKey(user)}
                          onCancel={closeKeyEditor}
                          onClear={() => onClearKey(user)}
                          token={token}
                        />
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

function EmployeeKeyEditor({
  user,
  form,
  setForm,
  saving,
  onSave,
  onCancel,
  onClear,
  token,
}: {
  user: Profile;
  form: EmployeeKeyForm;
  setForm: (value: EmployeeKeyForm) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
  onClear: () => void;
  token: string | null;
}) {
  const [imageProbeLoading, setImageProbeLoading] = useState(false);
  const [imageModelOptions, setImageModelOptions] = useState<string[]>([]);
  const [imageSuggested, setImageSuggested] = useState<Set<string>>(new Set());
  const [imageSelected, setImageSelected] = useState<Set<string>>(new Set());
  const [imageProbeError, setImageProbeError] = useState('');

  const [visionProbeLoading, setVisionProbeLoading] = useState(false);
  const [visionModelOptions, setVisionModelOptions] = useState<string[]>([]);
  const [visionSuggested, setVisionSuggested] = useState<Set<string>>(new Set());
  const [visionSelected, setVisionSelected] = useState<Set<string>>(new Set());
  const [visionProbeError, setVisionProbeError] = useState('');

  function patch(p: Partial<EmployeeKeyForm>) {
    setForm({ ...form, ...p });
  }

  async function probeModels(type: 'image' | 'vision') {
    if (!token) return;
    const baseUrl = type === 'image' ? form.image_base_url : form.vision_base_url;
    const apiKey = type === 'image' ? form.image_api_key : form.vision_api_key;
    const setLoading = type === 'image' ? setImageProbeLoading : setVisionProbeLoading;
    const setOptions = type === 'image' ? setImageModelOptions : setVisionModelOptions;
    const setSuggested = type === 'image' ? setImageSuggested : setVisionSuggested;
    const setSelected = type === 'image' ? setImageSelected : setVisionSelected;
    const setError = type === 'image' ? setImageProbeError : setVisionProbeError;
    const existingModels = (type === 'image' ? form.image_models : form.vision_models)
      .split(',').map((m) => m.trim()).filter(Boolean);

    if (!baseUrl.trim()) { setError('请先填写 Base URL'); return; }
    if (!apiKey.trim()) { setError('请先填写 API Key'); return; }

    try {
      setLoading(true);
      setError('');
      const res = await fetch('/api/admin/probe-models', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ baseUrl, apiKey }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || `读取模型失败 HTTP ${res.status}`);
      const models: string[] = json.models || [];
      const suggested: string[] = type === 'image' ? json.suggestedImageModels || [] : json.suggestedVisionModels || [];
      setOptions(models);
      setSuggested(new Set(suggested));
      setSelected(new Set([...existingModels.filter((m) => models.includes(m)), ...suggested]));
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setLoading(false);
    }
  }

  function toggleModel(type: 'image' | 'vision', model: string) {
    const selected = type === 'image' ? imageSelected : visionSelected;
    const setSelected = type === 'image' ? setImageSelected : setVisionSelected;
    const next = new Set(selected);
    if (next.has(model)) next.delete(model);
    else next.add(model);
    setSelected(next);
  }

  function applySelectedModels(type: 'image' | 'vision') {
    const selected = type === 'image' ? imageSelected : visionSelected;
    const arr = Array.from(selected);
    if (arr.length === 0) {
      window.alert('请至少勾选 1 个模型');
      return;
    }
    if (type === 'image') {
      patch({ image_models: arr.join(','), image_default_model: form.image_default_model || arr[0] });
    } else {
      patch({ vision_models: arr.join(','), vision_default_model: form.vision_default_model || arr[0] });
    }
  }

  return (
    <div style={styles.keyEditor}>
      <div style={styles.keyEditorHeader}>
        <div>
          <h3 style={styles.blockTitle}>为 {user.email} 分配独立 API Key</h3>
          <p style={styles.text}>
            填写后该员工生图 / 反推将使用这套独立配置。留空表示退回接口分组或 .env 兜底。
            <br />优先级：员工独立 Key（这里）&gt; 接口分组 &gt; .env.local。
          </p>
        </div>
        <div style={styles.actionRow}>
          <button className="btn" onClick={onSave} disabled={saving}>
            {saving ? '⏳ 保存中...' : '🔑 保存 API Key'}
          </button>
          <button className="btn secondary" onClick={onCancel} disabled={saving}>
            ❌ 取消
          </button>
          {(user.image_api_key || user.vision_api_key) && (
            <button className="btn danger small" onClick={onClear} disabled={saving}>
              🧹 清空 Key
            </button>
          )}
        </div>
      </div>

      <Field label="📝 账号备注（重要！方便管理员记住这个 Key 是给谁/做什么的）">
        <input
          className="input"
          value={form.api_note}
          onChange={(e) => patch({ api_note: e.target.value })}
          placeholder="例如：张三的 yunwu 账号 / 内部充值 200 元 / 有效期到 2026-06-30"
        />
      </Field>

      <h4 style={styles.blockTitle}>🎨 图片生成接口（图生图、批量、局部修改）</h4>
      <div style={styles.twoCol}>
        <Field label="Base URL">
          <input className="input" value={form.image_base_url} onChange={(e) => patch({ image_base_url: e.target.value })} placeholder="https://yunwu.ai/v1" />
        </Field>
        <Field label="API Key">
          <input className="input" value={form.image_api_key} onChange={(e) => patch({ image_api_key: e.target.value })} placeholder="sk-..." />
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
        <button
          className="btn ghost small"
          onClick={() => probeModels('image')}
          disabled={imageProbeLoading || !form.image_base_url || !form.image_api_key}
        >
          {imageProbeLoading ? '⏳ 探测中...' : '🔍 测试连接 & 读取可用模型'}
        </button>
        {imageProbeError && <span style={{ color: '#fca5a5', fontSize: 12 }}>{imageProbeError}</span>}
      </div>

      {imageModelOptions.length > 0 && (
        <div style={styles.modelPicker}>
          <div style={styles.modelPickerHeader}>
            <strong>共发现 {imageModelOptions.length} 个模型</strong>
            <span style={{ color: '#fed7aa', marginLeft: 8, fontSize: 12 }}>
              自动勾选 {imageSuggested.size} 个图片类模型，可手动调整
            </span>
            <button className="btn small" style={{ marginLeft: 'auto' }} onClick={() => applySelectedModels('image')}>
              ✅ 应用勾选的 {imageSelected.size} 个
            </button>
          </div>
          <div style={styles.modelGrid}>
            {imageModelOptions.map((m) => {
              const isSelected = imageSelected.has(m);
              const isSuggested = imageSuggested.has(m);
              return (
                <label
                  key={m}
                  style={{
                    ...styles.modelChip,
                    ...(isSelected ? styles.modelChipSelected : {}),
                    ...(isSuggested && !isSelected ? styles.modelChipSuggested : {}),
                  }}
                >
                  <input type="checkbox" checked={isSelected} onChange={() => toggleModel('image', m)} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m}</span>
                  {isSuggested && <span style={styles.modelChipTag}>推荐</span>}
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div style={styles.twoCol}>
        <Field label="默认模型">
          <input className="input" value={form.image_default_model} onChange={(e) => patch({ image_default_model: e.target.value })} placeholder="gpt-image-2-all" />
        </Field>
        <Field label="可选模型（逗号分隔）">
          <input className="input" value={form.image_models} onChange={(e) => patch({ image_models: e.target.value })} placeholder="gpt-image-2-all,gpt-image-2" />
        </Field>
      </div>

      <h4 style={styles.blockTitle}>🔮 反推 / 识图接口</h4>
      <div style={styles.twoCol}>
        <Field label="Base URL">
          <input className="input" value={form.vision_base_url} onChange={(e) => patch({ vision_base_url: e.target.value })} placeholder="https://yunwu.ai/v1" />
        </Field>
        <Field label="API Key">
          <input className="input" value={form.vision_api_key} onChange={(e) => patch({ vision_api_key: e.target.value })} placeholder="sk-..." />
        </Field>
      </div>

      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap', marginTop: 10 }}>
        <button
          className="btn ghost small"
          onClick={() => probeModels('vision')}
          disabled={visionProbeLoading || !form.vision_base_url || !form.vision_api_key}
        >
          {visionProbeLoading ? '⏳ 探测中...' : '🔍 测试连接 & 读取可用模型'}
        </button>
        {visionProbeError && <span style={{ color: '#fca5a5', fontSize: 12 }}>{visionProbeError}</span>}
      </div>

      {visionModelOptions.length > 0 && (
        <div style={styles.modelPicker}>
          <div style={styles.modelPickerHeader}>
            <strong>共发现 {visionModelOptions.length} 个模型</strong>
            <span style={{ color: '#fed7aa', marginLeft: 8, fontSize: 12 }}>
              自动勾选 {visionSuggested.size} 个文字/识图类模型，可手动调整
            </span>
            <button className="btn small" style={{ marginLeft: 'auto' }} onClick={() => applySelectedModels('vision')}>
              ✅ 应用勾选的 {visionSelected.size} 个
            </button>
          </div>
          <div style={styles.modelGrid}>
            {visionModelOptions.map((m) => {
              const isSelected = visionSelected.has(m);
              const isSuggested = visionSuggested.has(m);
              return (
                <label
                  key={m}
                  style={{
                    ...styles.modelChip,
                    ...(isSelected ? styles.modelChipSelected : {}),
                    ...(isSuggested && !isSelected ? styles.modelChipSuggested : {}),
                  }}
                >
                  <input type="checkbox" checked={isSelected} onChange={() => toggleModel('vision', m)} />
                  <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis' }}>{m}</span>
                  {isSuggested && <span style={styles.modelChipTag}>推荐</span>}
                </label>
              );
            })}
          </div>
        </div>
      )}

      <div style={styles.twoCol}>
        <Field label="默认模型">
          <input className="input" value={form.vision_default_model} onChange={(e) => patch({ vision_default_model: e.target.value })} placeholder="gemini-3.1-pro-preview" />
        </Field>
        <Field label="可选模型（逗号分隔）">
          <input className="input" value={form.vision_models} onChange={(e) => patch({ vision_models: e.target.value })} placeholder="gemini-3.1-pro-preview,gemini-3-flash-preview" />
        </Field>
      </div>
    </div>
  );
}

function ApiGroupsPanel({
  groups,
  editing,
  saving,
  onEdit,
  onNew,
  onPatch,
  onSave,
  onDisable,
}: {
  groups: ApiGroup[];
  editing: ApiGroup;
  saving: boolean;
  onEdit: (group: ApiGroup) => void;
  onNew: () => void;
  onPatch: (patch: Partial<ApiGroup>) => void;
  onSave: () => void;
  onDisable: (id?: string) => void;
}) {
  return (
    <section className="card" style={styles.section}>
      <div style={styles.sectionHeader}>
        <div>
          <h2 style={styles.sectionTitle}>接口分组管理</h2>
          <p style={styles.text}>
            如果不想给每个员工单独配 Key，可以创建接口组让多人共享。员工独立 Key 优先级更高。
          </p>
        </div>
        <div style={styles.headerActions}>
          <button className="btn secondary small" onClick={onNew}>➕ 新增接口组</button>
          <button className="btn small" onClick={onSave} disabled={saving}>
            {saving ? '⏳ 保存中...' : '💾 保存接口组'}
          </button>
        </div>
      </div>

      <div style={styles.groupGrid}>
        <div className="card" style={styles.configCard}>
          <h3 style={styles.configTitle}>{editing.id ? `编辑：${editing.name}` : '新增接口组'}</h3>
          <div style={styles.twoCol}>
            <Field label="接口组名称">
              <input className="input" value={editing.name} onChange={(e) => onPatch({ name: e.target.value })} placeholder="三合内部 / 朋友A" />
            </Field>
            <Field label="状态">
              <select className="select" value={editing.status} onChange={(e) => onPatch({ status: e.target.value as any })}>
                <option value="active">active</option>
                <option value="disabled">disabled</option>
              </select>
            </Field>
          </div>

          <h3 style={styles.blockTitle}>图片生成接口</h3>
          <Field label="Base URL"><input className="input" value={editing.image_base_url} onChange={(e) => onPatch({ image_base_url: e.target.value })} /></Field>
          <Field label="API Key"><input className="input" value={editing.image_api_key} onChange={(e) => onPatch({ image_api_key: e.target.value })} placeholder="sk-..." /></Field>
          <div style={styles.twoCol}>
            <Field label="默认模型"><input className="input" value={editing.image_default_model} onChange={(e) => onPatch({ image_default_model: e.target.value })} /></Field>
            <Field label="尺寸"><input className="input" value={editing.image_size} onChange={(e) => onPatch({ image_size: e.target.value })} /></Field>
          </div>
          <Field label="可选模型（逗号分隔）"><textarea className="textarea" value={editing.image_models} onChange={(e) => onPatch({ image_models: e.target.value })} /></Field>
          <Field label="备注"><textarea className="textarea" value={editing.image_note} onChange={(e) => onPatch({ image_note: e.target.value })} /></Field>

          <h3 style={styles.blockTitle}>反推 / 识图接口</h3>
          <Field label="Base URL"><input className="input" value={editing.vision_base_url} onChange={(e) => onPatch({ vision_base_url: e.target.value })} /></Field>
          <Field label="API Key"><input className="input" value={editing.vision_api_key} onChange={(e) => onPatch({ vision_api_key: e.target.value })} placeholder="sk-..." /></Field>
          <Field label="默认模型"><input className="input" value={editing.vision_default_model} onChange={(e) => onPatch({ vision_default_model: e.target.value })} /></Field>
          <Field label="可选模型（逗号分隔）"><textarea className="textarea" value={editing.vision_models} onChange={(e) => onPatch({ vision_models: e.target.value })} /></Field>
          <Field label="备注"><textarea className="textarea" value={editing.vision_note} onChange={(e) => onPatch({ vision_note: e.target.value })} /></Field>
        </div>

        <div className="card" style={styles.configCard}>
          <h3 style={styles.configTitle}>已有接口组</h3>
          <div style={styles.groupList}>
            {groups.length ? (
              groups.map((group) => (
                <div key={group.id} style={styles.groupItem}>
                  <div>
                    <div style={styles.groupName}>{group.name}</div>
                    <div style={styles.text}>图片：{group.image_default_model || '-'} ｜ 反推：{group.vision_default_model || '-'}</div>
                    <div style={styles.text}>状态：{group.status} ｜ 更新：{formatTime(group.updated_at)}</div>
                  </div>
                  <div style={styles.actionRow}>
                    <button className="btn secondary small" onClick={() => onEdit(group)}>✏️ 编辑</button>
                    <button className="btn danger small" onClick={() => onDisable(group.id)}>🚫 禁用</button>
                  </div>
                </div>
              ))
            ) : (
              <div style={styles.noticeCard}>还没有接口组。请先在左侧新增一个，例如"三合内部接口"。</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function CrossBorderTemplatesPanel({
  templates,
  editing,
  saving,
  onEdit,
  onNew,
  onPatch,
  onSave,
  onDisable,
}: {
  templates: CrossBorderTemplate[];
  editing: CrossBorderTemplate;
  saving: boolean;
  onEdit: (template: CrossBorderTemplate) => void;
  onNew: () => void;
  onPatch: (patch: Partial<CrossBorderTemplate>) => void;
  onSave: () => void;
  onDisable: (id?: string) => void;
}) {
  return (
    <section className="card" style={styles.section}>
      <div style={styles.sectionHeader}>
        <div>
          <h2 style={styles.sectionTitle}>跨境图片专区模板</h2>
          <p style={styles.text}>
            员工在前台上传产品图后，会先按这里的模板生成生图指令，再用该指令生成跨境商品图。
          </p>
        </div>
        <div style={styles.headerActions}>
          <button className="btn secondary small" onClick={onNew}>➕ 新增模板</button>
          <button className="btn small" onClick={onSave} disabled={saving}>
            {saving ? '⏳ 保存中...' : '💾 保存模板'}
          </button>
        </div>
      </div>

      <div style={styles.groupGrid}>
        <div className="card" style={styles.configCard}>
          <h3 style={styles.configTitle}>{editing.id ? `编辑：${editing.name}` : '新增跨境模板'}</h3>
          <div style={styles.twoCol}>
            <Field label="模板名称">
              <input
                className="input"
                value={editing.name}
                onChange={(e) => onPatch({ name: e.target.value })}
                placeholder="Amazon 主图 / 场景图 / 卖点图"
              />
            </Field>
            <Field label="状态">
              <select className="select" value={editing.status} onChange={(e) => onPatch({ status: e.target.value as any })}>
                <option value="active">active</option>
                <option value="disabled">disabled</option>
              </select>
            </Field>
          </div>

          <Field label="后台指令模板">
            <textarea
              className="textarea"
              style={{ minHeight: 210 }}
              value={editing.prompt_template}
              onChange={(e) => onPatch({ prompt_template: e.target.value })}
              placeholder="这里写给识图模型看的规则，例如：保留产品主体，生成适合 Amazon 的主图指令..."
            />
          </Field>

          <Field label="默认负向提示词">
            <textarea
              className="textarea"
              style={{ minHeight: 120 }}
              value={editing.negative_prompt}
              onChange={(e) => onPatch({ negative_prompt: e.target.value })}
              placeholder="禁止出现水印、文字乱码、人脸、改变产品结构等"
            />
          </Field>

          <div style={styles.twoCol}>
            <Field label="默认每方案出图张数">
              <select
                className="select"
                value={editing.default_image_count}
                onChange={(e) => onPatch({ default_image_count: Number(e.target.value) })}
              >
                {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n}>{n} 张</option>
                ))}
              </select>
              <div style={{ fontSize: 11, color: '#94a3b8', marginTop: 6, lineHeight: 1.5 }}>
                这里设置的是「每个设计方案」会出几张图。员工实际总出图数 = 前台「方案数量」× 这里的张数。
                <br />
                例如：方案数 5、此值 1 → 一次出 5 张；方案数 5、此值 3 → 一次出 15 张。
              </div>
            </Field>
            <Field label="排序">
              <input
                className="input"
                type="number"
                value={editing.sort_order}
                onChange={(e) => onPatch({ sort_order: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div style={styles.twoCol}>
            <Field label="默认比例">
              <select
                className="select"
                value={editing.default_image_ratio}
                onChange={(e) => onPatch({ default_image_ratio: e.target.value })}
              >
                <option value="1:1">1:1 正方形</option>
                <option value="3:4">3:4 纵向</option>
                <option value="4:3">4:3 横向</option>
                <option value="9:16">9:16 竖屏</option>
                <option value="16:9">16:9 横屏</option>
              </select>
            </Field>
            <Field label="默认清晰度">
              <select
                className="select"
                value={editing.default_image_size}
                onChange={(e) => onPatch({ default_image_size: e.target.value })}
              >
                <option value="1024x1024">1K（1024px）</option>
                <option value="1536x1536">1.5K（1536px）</option>
                <option value="2048x2048">2K（2048px）</option>
              </select>
            </Field>
          </div>
        </div>

        <div className="card" style={styles.configCard}>
          <h3 style={styles.configTitle}>已有模板</h3>
          <div style={styles.groupList}>
            {templates.length ? (
              templates.map((template) => (
                <div key={template.id || template.name} style={styles.groupItem}>
                  <div>
                    <div style={styles.groupName}>{template.name}</div>
                    <div style={styles.text}>
                      状态：{template.status} ｜ 每方案 {template.default_image_count} 张 ｜ {template.default_image_ratio} ｜ {template.default_image_size}
                    </div>
                    <div style={styles.text}>排序：{template.sort_order} ｜ 更新：{formatTime(template.updated_at)}</div>
                  </div>
                  <div style={styles.actionRow}>
                    <button className="btn secondary small" onClick={() => onEdit(template)}>✏️ 编辑</button>
                    <button className="btn danger small" onClick={() => onDisable(template.id)}>🚫 禁用</button>
                  </div>
                </div>
              ))
            ) : (
              <div style={styles.noticeCard}>还没有模板。请先在左侧新增一个跨境商品图模板。</div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

function UsagePanel({ logs }: { logs: UsageLog[] }) {
  const byGroup = useMemo(() => {
    const map = new Map<string, { count: number; images: number }>();
    logs.forEach((log) => {
      const name = log.api_group_name || '未记录接口组';
      const cur = map.get(name) || { count: 0, images: 0 };
      cur.count += 1;
      cur.images += Number(log.image_count || 0);
      map.set(name, cur);
    });
    return Array.from(map.entries()).map(([name, value]) => ({ name, ...value }));
  }, [logs]);

  return (
    <>
      <section className="card" style={styles.section}>
        <h2 style={styles.sectionTitle}>按 Key 来源统计</h2>
        <div style={styles.miniGrid}>
          {byGroup.map((item) => (
            <div className="card" key={item.name} style={styles.statCard}>
              <div style={styles.statLabel}>{item.name}</div>
              <div style={styles.statValue}>{item.images}</div>
              <p style={styles.text}>操作 {item.count} 次</p>
            </div>
          ))}
        </div>
      </section>
      <section className="card" style={styles.section}>
        <h2 style={styles.sectionTitle}>使用记录</h2>
        <UsageTable logs={logs} />
      </section>
    </>
  );
}

function UsageTable({ logs }: { logs: UsageLog[] }) {
  return (
    <div style={styles.tableWrap}>
      <table className="table">
        <thead>
          <tr>
            <th>时间</th>
            <th>账号</th>
            <th>Key 来源</th>
            <th>操作</th>
            <th>模型</th>
            <th>张数</th>
            <th>重试</th>
            <th>摘要</th>
          </tr>
        </thead>
        <tbody>
          {logs.length ? (
            logs.map((log) => (
              <tr key={log.id}>
                <td>{formatTime(log.created_at)}</td>
                <td>{log.email || '-'}</td>
                <td>{log.api_group_name || log.metadata?.keySource || '-'}</td>
                <td>{log.action || '-'}</td>
                <td>{log.model || '-'}</td>
                <td>{log.image_count || 0}</td>
                <td>{log.attempt_count || log.metadata?.attempts || 1}</td>
                <td><div style={styles.promptText}>{log.metadata?.errors?.[0] || log.metadata?.keySourceName || log.metadata?.keySource || '-'}</div></td>
              </tr>
            ))
          ) : (
            <tr><td style={styles.emptyTd} colSpan={8}>暂无使用记录</td></tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function GroupSelect({
  value,
  groups,
  onChange,
}: {
  value: string;
  groups: ApiGroup[];
  onChange: (value: string) => void;
}) {
  return (
    <select className="select" value={value || ''} onChange={(e) => onChange(e.target.value)}>
      <option value="">默认接口组 / 未绑定</option>
      {groups.map((group) => (
        <option key={group.id} value={group.id || ''}>{group.name}（{group.status}）</option>
      ))}
    </select>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={styles.field}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

function formatTime(value?: string) {
  if (!value) return '-';
  try {
    return new Date(value).toLocaleString('zh-CN', { hour12: false });
  } catch {
    return value;
  }
}

const styles: Record<string, React.CSSProperties> = {
  page: { minHeight: '100vh', color: '#f1f5f9', fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif' },
  header: { display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'center', margin: 24, padding: 20 },
  brandRow: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 8 },
  brand: { fontWeight: 800, letterSpacing: 0.5, fontSize: 16 },
  title: { fontSize: 26, margin: '0 0 8px', background: 'linear-gradient(135deg, #fff, #fed7aa)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent', backgroundClip: 'text' },
  text: { color: '#94a3b8', fontSize: 13, margin: 0, lineHeight: 1.6 },
  headerActions: { display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' },
  card: { maxWidth: 720, margin: '120px auto', padding: 28 },
  noticeCard: { padding: 14, borderRadius: 14, color: '#bfdbfe', background: 'rgba(37,99,235,0.08)', border: '1px solid rgba(96,165,250,0.20)', marginBottom: 14, fontSize: 13, lineHeight: 1.6 },
  statsGrid: { display: 'grid', gridTemplateColumns: 'repeat(6, minmax(0, 1fr))', gap: 14, marginBottom: 22 },
  miniGrid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 14 },
  createGrid: { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 14, alignItems: 'end' },
  createActionBox: { display: 'grid', gap: 8, alignSelf: 'end' },
  statCard: { padding: 18 },
  statLabel: { color: '#94a3b8', fontSize: 12, marginBottom: 10, letterSpacing: '0.08em', textTransform: 'uppercase' as const },
  statValue: { fontSize: 28, fontWeight: 800, color: '#fb923c', textShadow: '0 0 18px rgba(251,146,60,0.40)' },
  section: { marginBottom: 24, padding: 22 },
  sectionHeader: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14, gap: 14 },
  sectionTitle: { margin: 0, fontSize: 20 },
  tableWrap: { overflowX: 'auto', borderRadius: 14, border: '1px solid rgba(255,255,255,0.06)' },
  badgeRow: { display: 'flex', gap: 6, flexWrap: 'wrap' as const },
  adminBadge: { display: 'inline-block', padding: '4px 9px', borderRadius: 999, color: '#fed7aa', background: 'rgba(251,146,60,0.15)', border: '1px solid rgba(251,146,60,0.40)', fontSize: 12 },
  employeeBadge: { display: 'inline-block', padding: '4px 9px', borderRadius: 999, color: '#bae6fd', background: 'rgba(6,182,212,0.12)', border: '1px solid rgba(6,182,212,0.30)', fontSize: 12 },
  activeBadge: { display: 'inline-block', padding: '4px 9px', borderRadius: 999, color: '#bbf7d0', background: 'rgba(34,197,94,0.12)', border: '1px solid rgba(34,197,94,0.30)', fontSize: 12 },
  disabledBadge: { display: 'inline-block', padding: '4px 9px', borderRadius: 999, color: '#fca5a5', background: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.30)', fontSize: 12 },
  actionRow: { display: 'flex', gap: 8, flexWrap: 'wrap' as const },
  promptText: { maxWidth: 420, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  groupGrid: { display: 'grid', gridTemplateColumns: 'minmax(0, 1.2fr) minmax(360px, 0.8fr)', gap: 16, alignItems: 'start' },
  configCard: { padding: 22 },
  configTitle: { margin: '0 0 12px', fontSize: 18, color: '#f8fafc' },
  blockTitle: { margin: '18px 0 10px', color: '#fed7aa', fontSize: 15 },
  groupList: { display: 'grid', gap: 10 },
  groupItem: { display: 'flex', justifyContent: 'space-between', gap: 12, padding: 14, borderRadius: 14, border: '1px solid rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.03)' },
  groupName: { color: '#fff', fontWeight: 800, marginBottom: 4 },
  twoCol: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 12 },
  field: { display: 'grid', gap: 6, marginTop: 10 },
  emptyTd: { padding: 28, textAlign: 'center' as const, color: '#64748b' },
  keyInfo: { display: 'grid', gap: 4, fontSize: 12 },
  keyConfigured: { color: '#86efac' },
  keyMissing: { color: '#64748b' },
  keyNote: {
    color: '#fed7aa',
    fontSize: 11,
    padding: '3px 6px',
    background: 'rgba(251,146,60,0.10)',
    borderRadius: 6,
    marginTop: 2,
    border: '1px solid rgba(251,146,60,0.20)',
    maxWidth: 280,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
  } as React.CSSProperties,
  keyEditorCell: { padding: 0, background: 'rgba(251,146,60,0.04)', borderTop: '1px solid rgba(251,146,60,0.20)' },
  keyEditor: { padding: 22, background: 'linear-gradient(180deg, rgba(251,146,60,0.06), transparent)' },
  keyEditorHeader: { display: 'flex', justifyContent: 'space-between', gap: 16, alignItems: 'flex-start', marginBottom: 18, flexWrap: 'wrap' as const },
  modelPicker: {
    marginTop: 12,
    padding: 14,
    borderRadius: 12,
    background: 'linear-gradient(180deg, rgba(6,182,212,0.06), rgba(168,85,247,0.03))',
    border: '1px solid rgba(6,182,212,0.20)',
  } as React.CSSProperties,
  modelPickerHeader: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    marginBottom: 10,
    flexWrap: 'wrap' as const,
  },
  modelGrid: {
    display: 'grid',
    gridTemplateColumns: 'repeat(auto-fill, minmax(220px, 1fr))',
    gap: 8,
    maxHeight: 320,
    overflowY: 'auto' as const,
    paddingRight: 4,
  } as React.CSSProperties,
  modelChip: {
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '8px 10px',
    borderRadius: 10,
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(148,163,184,0.14)',
    fontSize: 12,
    color: '#cbd5e1',
    cursor: 'pointer',
    transition: 'all 0.2s',
  } as React.CSSProperties,
  modelChipSelected: {
    background: 'rgba(251,146,60,0.18)',
    border: '1px solid rgba(251,146,60,0.50)',
    color: '#fed7aa',
    boxShadow: '0 0 0 1px rgba(251,146,60,0.25), 0 4px 12px rgba(251,146,60,0.12)',
  } as React.CSSProperties,
  modelChipSuggested: {
    background: 'rgba(6,182,212,0.10)',
    border: '1px solid rgba(6,182,212,0.30)',
    color: '#bae6fd',
  } as React.CSSProperties,
  modelChipTag: {
    fontSize: 10,
    padding: '2px 6px',
    borderRadius: 999,
    background: 'rgba(6,182,212,0.20)',
    border: '1px solid rgba(6,182,212,0.30)',
    color: '#bae6fd',
    flexShrink: 0,
  } as React.CSSProperties,
};
