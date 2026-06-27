'use client';

/**
 * Workspace 主入口（重构后的薄壳）
 * ---------------------------------------------------------------
 * 拆分说明：
 *   - 所有 type 定义     → ./_shared/types
 *   - 所有 style 对象    → ./_shared/styles
 *   - 工具函数 / 默认值  → ./_shared/utils
 *   - 通用 UI 组件       → ./_components/*
 *   - 6 个 Tab 业务模块  → ./_modules/*
 *
 * 这里只保留两件事：
 *   1. 集中管理整个工作台的 React state 和所有业务函数（generate / loadXxx / 画布交互等）
 *   2. 渲染整体布局，并把 state 和回调通过 props 注入到子模块
 *
 * 渐进式重构原则：state 和 effect 全部保持不变，只挪走 UI 和样式。员工日常使用应零感知。
 */

import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { ZoomIn, PenLine, Pencil, RefreshCw, Download, Trash2, Copy, Brain } from 'lucide-react';
import { Header } from '@/components/Header';
import { useSessionGuard } from '@/components/useSessionGuard';
import { normalizeImageResults, summarizeImageResponseError } from '@/lib/imageResponses';

import dynamic from 'next/dynamic';

// 共享类型 / 样式 / 工具
import type {
  AnnotationState,
  ApiSettings,
  BatchSlot,
  BoardItem,
  RegenParams,
  CrossBorderPlan,
  CrossBorderPlanHistory,
  CrossBorderTemplate,
  DragState,
  HistoryItem,
  RefImage,
  Result,
  TabKey,
} from './_shared/types';
import {
  canvasStyles,
  globalTechCss,
  panelStyles,
  railStyles,
} from './_shared/styles';
import { defaultApiSettings } from './_shared/utils';
import {
  getClientImageConcurrency,
  getClientImageRetryLimit,
  getImageRetryDelayMs,
  isRetryableImageError,
  sanitizeUpstreamErrorMessage,
} from './_shared/imageRetry';

// 通用组件
import { AnnotationModal } from './_components/AnnotationModal';
import { CanvasToolbar } from './_components/CanvasToolbar';
import { CrossBorderPlanModal } from './_components/CrossBorderPlanModal';
import { ModeButton } from './_components/ModeButton';
import { DebouncedTextarea } from './_components/PrettyUpload';

// 6 个业务模块（动态导入，按需加载，减少首屏体积）
const BatchTab = dynamic(() => import('./_modules/batch').then((m) => ({ default: m.BatchTab })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });
const CrossBorderTab = dynamic(() => import('./_modules/cross-border').then((m) => ({ default: m.CrossBorderTab })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });
const EditTab = dynamic(() => import('./_modules/edit').then((m) => ({ default: m.EditTab })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });
const HistoryPanel = dynamic(() => import('./_modules/history').then((m) => ({ default: m.HistoryPanel })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });
const ImageToImageTab = dynamic(() => import('./_modules/image-to-image').then((m) => ({ default: m.ImageToImageTab })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });
const ReverseTab = dynamic(() => import('./_modules/reverse').then((m) => ({ default: m.ReverseTab })), { ssr: false, loading: () => <div className="card" style={{ padding: 20 }}>加载中...</div> });

// 仅用于「识图(/api/reverse)」的图片瘦身：缩小尺寸、压缩体积，加快出指令速度。
// 出图(/api/generate)不调用本函数，仍用原图，成图细节不受影响。
// 透明 PNG 保持 PNG（避免透明变黑底）；其余转 JPEG 压缩；任何异常都回退原图。
async function shrinkImageForReverse(dataUrl: string, maxEdge = 1280, quality = 0.82): Promise<string> {
  try {
    if (typeof document === 'undefined') return dataUrl;
    if (!dataUrl || !dataUrl.startsWith('data:image/')) return dataUrl;
    const isPng = dataUrl.startsWith('data:image/png');

    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = document.createElement('img');
      im.onload = () => resolve(im);
      im.onerror = reject;
      im.src = dataUrl;
    });

    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    if (!w || !h) return dataUrl;
    if (Math.max(w, h) <= maxEdge) return dataUrl; // 已经够小就不动，避免无谓重编码

    const scale = maxEdge / Math.max(w, h);
    const tw = Math.round(w * scale);
    const th = Math.round(h * scale);

    const canvas = document.createElement('canvas');
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext('2d');
    if (!ctx) return dataUrl;
    ctx.drawImage(img, 0, 0, tw, th);

    const out = isPng ? canvas.toDataURL('image/png') : canvas.toDataURL('image/jpeg', quality);
    return out && out.length < dataUrl.length ? out : dataUrl; // 压完反而更大就用原图
  } catch {
    return dataUrl; // 任何异常都回退原图，绝不影响功能
  }
}

export default function WorkspacePage() {
  const { ready, token, profile, error, getFreshToken } = useSessionGuard();

  const [tab, setTab] = useState<TabKey>('image');

  const [globalPrompt, setGlobalPrompt] = useState('');
  const [negativePrompt, setNegativePrompt] = useState('');
  const [model, setModel] = useState('gpt-image-2-all');
  const [imageModels, setImageModels] = useState<string[]>(['gpt-image-2-all']);
  const [visionModels, setVisionModels] = useState<string[]>(['gemini-3.1-pro-preview']);

  // 出图供应商：让员工自由选择用 openai(官方/中转) 还是 gemini(Google)。列表来自 /api/models。
  const [providers, setProviders] = useState<Array<{ id: string; label: string; models: string[]; defaultModel: string }>>([
    { id: 'openai', label: 'OpenAI / 中转', models: ['gpt-image-2-all'], defaultModel: 'gpt-image-2-all' },
  ]);
  const [provider, setProvider] = useState<'openai' | 'gemini'>(() => {
    if (typeof window === 'undefined') return 'openai';
    return window.localStorage.getItem('sanhe-image-provider') === 'gemini' ? 'gemini' : 'openai';
  });

  // 当前 API Key 对接信息（来源 + 默认模型），用于界面展示「我对接的是哪个」
  const [modelInfo, setModelInfo] = useState<{
    keySource: 'user' | 'group' | 'env';
    apiGroupName: string;
    defaultImageModel: string;
    defaultVisionModel: string;
  }>({
    keySource: 'env',
    apiGroupName: '',
    defaultImageModel: 'gpt-image-2-all',
    defaultVisionModel: 'gemini-3.1-pro-preview',
  });

  const [imageCount, setImageCount] = useState(1);
  const [imageRatio, setImageRatio] = useState('1:1');
  const [imageSize, setImageSize] = useState('1024x1024');

  const [commonRefs, setCommonRefs] = useState<RefImage[]>([]);
  const [editRefs, setEditRefs] = useState<RefImage[]>([]);
  const [editTargetImages, setEditTargetImages] = useState<RefImage[]>([]);
  const [editGuideImages, setEditGuideImages] = useState<RefImage[]>([]);
  const [editPrompt, setEditPrompt] = useState('');

  const [batchSlots, setBatchSlots] = useState<BatchSlot[]>([
    { name: '图1 主图', prompt: '', fileName: '', base64: '' },
    { name: '图2 尺寸图', prompt: '', fileName: '', base64: '' },
    { name: '图3 卖点图', prompt: '', fileName: '', base64: '' },
    { name: '图4 场景图', prompt: '', fileName: '', base64: '' },
  ]);
  const [selectedBatchIndexes, setSelectedBatchIndexes] = useState<number[]>([0, 1, 2, 3]);

  const [reverseImage, setReverseImage] = useState<RefImage | null>(null);
  const [reverseTemplate, setReverseTemplate] = useState(
    `请按照以下结构化字段输出生图提示词（每个字段独立一行，不要省略）：
- 主体识别：产品名称 / 品类 / 用途
- 主体形状：外形结构、关键部件
- 主体颜色：主色 / 辅色 / 配色比例
- 主体材质：材质、表面质感
- 比例尺寸：体积感
- 构图视角：俯视 / 平视 / 45 度 / 特写
- 背景设置：颜色、场景、道具
- 光照氛围：自然光 / 棚拍 / 顶光 / 侧光
- 卖点表达：突出哪些卖点

最后追加一行【硬性约束】：保留主体形状、颜色、材质、品牌标识与比例不变，仅可优化背景、构图、光照与卖点表达。`
  );
  const [reverseOutput, setReverseOutput] = useState('');

  const [crossBorderTemplates, setCrossBorderTemplates] = useState<CrossBorderTemplate[]>([]);
  const [crossBorderTemplateId, setCrossBorderTemplateId] = useState('');
  const [crossBorderImage, setCrossBorderImage] = useState<RefImage | null>(null);
  const [crossBorderPrompt, setCrossBorderPrompt] = useState('');
  const [crossBorderExtra, setCrossBorderExtra] = useState('');
  const [crossBorderNegativePrompt, setCrossBorderNegativePrompt] = useState('');
  const [crossBorderPromptModel, setCrossBorderPromptModel] = useState('gemini-3.1-pro-preview');
  // 跨境专区「出图模型」：独立于指令模型，决定模仿套图实际用哪个模型出图。
  const [crossBorderImageModel, setCrossBorderImageModel] = useState('gpt-image-2-all');
  const [crossBorderImageCount, setCrossBorderImageCount] = useState(1);
  const [crossBorderPlanCount, setCrossBorderPlanCount] = useState(5);
  const [crossBorderImageRatio, setCrossBorderImageRatio] = useState('1:1');
  const [crossBorderImageSize, setCrossBorderImageSize] = useState('1024x1024');
  const [crossBorderMainRefs, setCrossBorderMainRefs] = useState<RefImage[]>([]);
  const [crossBorderAssistRefs, setCrossBorderAssistRefs] = useState<RefImage[]>([]);
  const [crossBorderMockRefs, setCrossBorderMockRefs] = useState<RefImage[]>([]);
  const [crossBorderProductInfo, setCrossBorderProductInfo] = useState('');
  const [crossBorderPlans, setCrossBorderPlans] = useState<CrossBorderPlan[]>([]);
  const [crossBorderPlanModalOpen, setCrossBorderPlanModalOpen] = useState(false);
  // 历史方案（每批「开始设计」存一份，可回看）+ 当前批次 id + 弹窗是否显示生成结果
  const [crossBorderPlanHistory, setCrossBorderPlanHistory] = useState<CrossBorderPlanHistory[]>([]);
  const [crossBorderBatchId, setCrossBorderBatchId] = useState('');
  const [planModalShowResults, setPlanModalShowResults] = useState(false);
  const [crossBorderDesignRunning, setCrossBorderDesignRunning] = useState(false);
  const [crossBorderRunningMessage, setCrossBorderRunningMessage] = useState('');

  // 生成锁：防止快速连续点击发起多轮重叠的生图请求
  const generatingRef = useRef(false);
  const [status, setStatus] = useState('等待操作');
  const [boardItems, setBoardItems] = useState<BoardItem[]>([]);
  const [retryingFailedImages, setRetryingFailedImages] = useState(false);
  const [selectedBoardIds, setSelectedBoardIds] = useState<Set<string>>(new Set());
  // 画布图片查看器（lightbox）：存当前查看图片在「可查看图片列表」中的下标
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [dragging, setDragging] = useState<DragState | null>(null);
  const [annotation, setAnnotation] = useState<AnnotationState | null>(null);

  const [promptHistory, setPromptHistory] = useState<HistoryItem[]>([]);
  const [imageHistory, setImageHistory] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [apiSettings, setApiSettings] = useState<ApiSettings>(() => defaultApiSettings());
  const [settingsSaving, setSettingsSaving] = useState(false);

  const importInputRef = useRef<HTMLInputElement | null>(null);
  const prevCrossBorderPlansRef = useRef('[]');
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const boardRestoredRef = useRef(false);
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const providerRef = useRef(provider);
  providerRef.current = provider;
  const failedRetryableCount = useMemo(
    () => boardItems.filter((item) => item.status === 'error' && !!item.regenParams).length,
    [boardItems]
  );

  useEffect(() => {
    if (!ready || !token) return;
    loadModels();
    loadHistory();
    loadCrossBorderTemplates();
    restoreSavedBoard();
    restoreSavedTabAndPlans();
  }, [ready, token]);

  // 记住员工选择的出图供应商，刷新后保持不变。
  useEffect(() => {
    try { localStorage.setItem('sanhe-image-provider', provider); } catch {}
  }, [provider]);

  // 跨境方案每次变化时自动持久化，刷新后可恢复；同时同步更新当前批次的历史方案
  // 用序列化比较避免内容未变时重复写入 localStorage，减少 UI 卡顿
  useEffect(() => {
    const serialized = JSON.stringify(crossBorderPlans);
    if (serialized === prevCrossBorderPlansRef.current) return;
    prevCrossBorderPlansRef.current = serialized;

    persistCrossBorderPlans(crossBorderPlans);
    if (crossBorderBatchId && crossBorderPlans.length) {
      upsertPlanHistory(crossBorderBatchId, crossBorderPlans);
    }
  }, [crossBorderPlans]);

  // 拖拽：使用 requestAnimationFrame 批量更新位置，
  // 避免每次 mousemove 触发 setState 导致全量 re-render 造成卡顿。
  useEffect(() => {
    if (!dragging) return;
    const drag = dragging;
    let rafPending = false;
    let latestX = drag.originX;
    let latestY = drag.originY;

    function handleMove(event: MouseEvent) {
      const dx = (event.clientX - drag.startX) / zoomRef.current;
      const dy = (event.clientY - drag.startY) / zoomRef.current;
      latestX = Math.max(0, drag.originX + dx);
      latestY = Math.max(0, drag.originY + dy);

      if (rafPending) return;
      rafPending = true;
      requestAnimationFrame(() => {
        rafPending = false;
        setBoardItems((items) =>
          items.map((item) =>
            item.id === drag.id
              ? { ...item, x: latestX, y: latestY }
              : item
          )
        );
      });
    }

    function handleUp() {
      setDragging(null);
    }

    window.addEventListener('mousemove', handleMove);
    window.addEventListener('mouseup', handleUp);

    return () => {
      window.removeEventListener('mousemove', handleMove);
      window.removeEventListener('mouseup', handleUp);
    };
  }, [dragging]);

  async function loadModels() {
    try {
      setStatus('正在读取模型配置...');

      const res = await fetch('/api/models', {
        cache: 'no-store',
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });

      const json = await res.json();

      const nextImageModels =
        Array.isArray(json.imageModels) && json.imageModels.length
          ? json.imageModels
          : ['gpt-image-2-all'];

      const nextVisionModels =
        Array.isArray(json.visionModels) && json.visionModels.length
          ? json.visionModels
          : ['gemini-3.1-pro-preview'];

      setImageModels(nextImageModels);
      setVisionModels(nextVisionModels);
      setCrossBorderPromptModel((current) =>
        current && nextVisionModels.includes(current) ? current : json.defaultVisionModel || nextVisionModels[0]
      );
      // 出图模型：保留用户已选（若仍有效），否则用默认图片模型
      setCrossBorderImageModel((current) =>
        current && nextImageModels.includes(current) ? current : json.defaultImageModel || nextImageModels[0]
      );

      // 记录当前 API Key 来源信息，供界面显示「我对接的是哪个」
      setModelInfo({
        keySource: json.keySource || 'env',
        apiGroupName: json.apiGroupName || '',
        defaultImageModel: json.defaultImageModel || nextImageModels[0],
        defaultVisionModel: json.defaultVisionModel || nextVisionModels[0],
      });

      // 多供应商：记录可选供应商；若当前所选供应商已不可用（如 gemini 未配置），回退到 openai。
      const nextProviders =
        Array.isArray(json.providers) && json.providers.length
          ? json.providers
          : [{
              id: 'openai',
              label: json.apiGroupName ? `OpenAI / 中转（${json.apiGroupName}）` : 'OpenAI / 中转',
              models: nextImageModels,
              defaultModel: json.defaultImageModel || nextImageModels[0],
            }];
      setProviders(nextProviders);
      setProvider((cur) => (nextProviders.some((p: any) => p.id === cur) ? cur : 'openai'));

      // 仅在模型列表变化导致当前选择的模型不可用时才回退到默认值，
      // 否则保留用户手动选择的模型，避免「刷新模型」后选择被覆盖。
      setModel((current) => {
        if (tabRef.current === 'reverse') {
          return nextVisionModels.includes(current) ? current : (json.defaultVisionModel || nextVisionModels[0]);
        }
        // 非识图：用「当前供应商」的模型列表校验/回退，避免切到 gemini 后仍残留 openai 模型名。
        const activeProv = nextProviders.find((p: any) => p.id === providerRef.current) || nextProviders[0];
        const cands: string[] = activeProv?.models?.length ? activeProv.models : nextImageModels;
        return cands.includes(current) ? current : (activeProv?.defaultModel || cands[0]);
      });

      setStatus('模型配置已刷新');
    } catch (err: any) {
      setStatus(`模型配置读取失败：${err?.message || String(err)}`);
    }
  }

  function handleTabChange(nextTab: TabKey) {
    setTab(nextTab);

    // 持久化当前 tab，刷新后能停留在同一个板块
    try {
      localStorage.setItem('sanhe-active-tab', nextTab);
    } catch {
      // 忽略本地缓存异常
    }

    if (nextTab === 'reverse') {
      setModel(visionModels[0] || 'gemini-3.1-pro-preview');
    } else if (nextTab === 'image' || nextTab === 'batch' || nextTab === 'edit' || nextTab === 'crossBorder') {
      setModel(imageModels[0] || 'gpt-image-2-all');
    }
  }

  // 跨境方案持久化：存储时去掉大体积的模仿图 base64，避免 localStorage 超容量
  function persistCrossBorderPlans(plans: CrossBorderPlan[]) {
    try {
      // 空数组直接跳过（不删除），避免首次渲染误清掉待恢复的数据
      if (!plans.length) return;
      const slim = plans.map((p) => ({ ...p, referenceImage: '' }));
      localStorage.setItem('sanhe-cross-border-plans', JSON.stringify(slim));
    } catch {
      // 忽略本地缓存异常（比如超容量）
    }
  }

  function restoreSavedTabAndPlans() {
    try {
      const savedTab = localStorage.getItem('sanhe-active-tab');
      if (savedTab) setTab(savedTab as TabKey);
    } catch {
      // 忽略
    }

    try {
      const raw = localStorage.getItem('sanhe-cross-border-plans');
      if (raw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved) && saved.length) {
          setCrossBorderPlans(saved);
        }
      }
    } catch {
      // 忽略
    }

    // 恢复历史方案
    try {
      const raw = localStorage.getItem('sanhe-cross-border-plan-history');
      if (raw) {
        const saved = JSON.parse(raw);
        if (Array.isArray(saved)) setCrossBorderPlanHistory(saved);
      }
    } catch {
      // 忽略
    }
  }

  // 把某一批方案写入 / 更新到历史方案（瘦身去掉大 base64，保留指令和结果 url）
  function upsertPlanHistory(batchId: string, plans: CrossBorderPlan[]) {
    if (!batchId || !plans.length) return;
    const slimPlans = plans.map((p) => ({ ...p, referenceImage: '', customReference: '' }));
    setCrossBorderPlanHistory((prev) => {
      const existing = prev.find((h) => h.id === batchId);
      let next: CrossBorderPlanHistory[];
      if (existing) {
        next = prev.map((h) => (h.id === batchId ? { ...h, plans: slimPlans } : h));
      } else {
        next = [{ id: batchId, createdAt: Date.now(), plans: slimPlans }, ...prev];
      }
      // 最多保留最近 20 批
      next = next.slice(0, 20);
      try {
        localStorage.setItem('sanhe-cross-border-plan-history', JSON.stringify(next));
      } catch {
        // 超容量则丢弃最旧的再试一次
        try {
          localStorage.setItem('sanhe-cross-border-plan-history', JSON.stringify(next.slice(0, 10)));
        } catch {
          // 忽略
        }
      }
      return next;
    });
  }

  // 查看历史方案：恢复这批方案到当前，打开模仿方案弹窗（显示生成结果）
  function viewCrossBorderPlanHistory(batch: CrossBorderPlanHistory) {
    setCrossBorderPlans(batch.plans);
    setCrossBorderBatchId(batch.id);
    setPlanModalShowResults(true);
    setCrossBorderPlanModalOpen(true);
  }

  function restoreSavedBoard() {
    if (boardRestoredRef.current) return;
    try {
      const raw = localStorage.getItem('sanhe-image-board');
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (Array.isArray(saved) && saved.length) {
        setBoardItems(saved);
        boardRestoredRef.current = true;
        setStatus('已恢复上次保存的画布');
      }
    } catch {
      // 忽略本地缓存异常
    }
  }

  async function loadHistory() {
    if (!token) return;

    try {
      setHistoryLoading(true);
      const res = await fetch('/api/history', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json?.error || `历史记录读取失败，HTTP ${res.status}`);
      }

      setPromptHistory(Array.isArray(json.promptHistory) ? json.promptHistory : []);
      setImageHistory(Array.isArray(json.imageHistory) ? json.imageHistory : []);
    } catch (err: any) {
      setStatus(`历史记录读取失败：${err?.message || String(err)}`);
    } finally {
      setHistoryLoading(false);
    }
  }

  async function loadCrossBorderTemplates() {
    if (!token) return;

    try {
      const res = await fetch('/api/cross-border/templates', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json?.error || `跨境模板读取失败，HTTP ${res.status}`);
      }

      const templates: CrossBorderTemplate[] = Array.isArray(json.templates) ? json.templates : [];
      setCrossBorderTemplates(templates);

      const firstTemplate = templates[0];
      if (firstTemplate) {
        setCrossBorderTemplateId((current) => current || firstTemplate.id);
        setCrossBorderNegativePrompt((current) => current || firstTemplate.negative_prompt || '');
        setCrossBorderImageCount((current) => current || Number(firstTemplate.default_image_count || 1));
        setCrossBorderPlanCount((current) => current || 5);
        setCrossBorderImageRatio((current) => current || firstTemplate.default_image_ratio || '1:1');
        setCrossBorderImageSize((current) => current || firstTemplate.default_image_size || '1024x1024');
      }

      if (json.warning) {
        setStatus(json.warning);
      }
    } catch (err: any) {
      setStatus(`跨境模板读取失败：${err?.message || String(err)}`);
    }
  }

  async function loadApiSettings() {
    if (!token) return;

    try {
      const res = await fetch('/api/settings', {
        headers: {
          Authorization: `Bearer ${token}`,
        },
        cache: 'no-store',
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json?.error || `接口配置读取失败，HTTP ${res.status}`);
      }

      setApiSettings({
        image: {
          ...defaultApiSettings().image,
          ...(json.image || {}),
        },
        vision: {
          ...defaultApiSettings().vision,
          ...(json.vision || {}),
        },
      });
    } catch (err: any) {
      setStatus(`接口配置读取失败：${err?.message || String(err)}`);
    }
  }

  async function saveApiSettings() {
    if (!token) {
      setStatus('登录 token 为空，请退出后重新登录。');
      return;
    }

    try {
      setSettingsSaving(true);
      const res = await fetch('/api/settings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(apiSettings),
      });

      const json = await res.json();

      if (!res.ok) {
        throw new Error(json?.error || `接口配置保存失败，HTTP ${res.status}`);
      }

      setStatus('接口配置已保存。请点击“刷新模型”或重新进入页面。');
      await loadModels();
    } catch (err: any) {
      setStatus(`接口配置保存失败：${err?.message || String(err)}`);
    } finally {
      setSettingsSaving(false);
    }
  }

  function getFinalPrompt(item: HistoryItem) {
    return String(item?.metadata?.summary || item?.metadata?.note || '').trim();
  }

  function usePromptHistory(item: HistoryItem) {
    const text = getFinalPrompt(item);
    setGlobalPrompt(text);

      if (item.action === 'reverse_prompt') {
        setReverseOutput(text);
        handleTabChange('image');
        setStatus('已把反推提示词填入主提示词。');
      } else if (item.action === 'cross_border') {
        setCrossBorderPrompt(text);
        handleTabChange('crossBorder');
        setStatus('已复用跨境专区历史提示词。');
      } else {
        handleTabChange(item.action === 'edit' ? 'edit' : item.action === 'batch' ? 'batch' : 'image');
        setStatus('已复用历史提示词。');
    }
  }

  function putHistoryImagesToBoard(item: HistoryItem) {
    const rawImages = item?.metadata?.images || [];
    const images = normalizeImages(Array.isArray(rawImages) ? { images: rawImages } : { images: [] });

    if (!images.length) {
      setStatus('这条历史记录里没有可恢复的图片 URL。');
      return;
    }

    addImagesToBoard(images, getFinalPrompt(item) || '历史图片');
    setStatus(`已从历史记录恢复 ${images.length} 张图片到画布。`);
  }

  if (!ready) {
    return (
      <div className="page" style={{ padding: 30 }}>
        加载中...
      </div>
    );
  }

  if (error) {
    return (
      <div className="page" style={{ padding: 30 }}>
        <h2>SANHE 加载失败</h2>
        <p className="error">{error}</p>
        <p className="notice">
          常见原因：.env.local 缺少 DATABASE_URL 或 AUTH_SECRET；没有运行 npm run db:init；profiles 表没有当前登录账号。
        </p>
        <button className="btn" onClick={() => (location.href = '/login')}>
          返回登录页
        </button>
      </div>
    );
  }

  async function fileToBase64(file: File) {
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });
  }

  async function addFiles(
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (value: RefImage[]) => void,
    current: RefImage[]
  ) {
    const files = Array.from(e.target.files || []);

    const images = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        base64: await fileToBase64(file),
      }))
    );

    setter([...current, ...images]);
    e.target.value = '';
  }

  function removeCommonRef(index: number) {
    setCommonRefs((items) => items.filter((_, i) => i !== index));
  }

  function clearCommonRefs() {
    setCommonRefs([]);
  }

  function removeEditRef(index: number) {
    setEditRefs((items) => items.filter((_, i) => i !== index));
  }

  function removeEditTarget(index: number) {
    setEditTargetImages((items) => items.filter((_, i) => i !== index));
  }

  function clearEditTargets() {
    setEditTargetImages([]);
  }

  function removeEditGuide(index: number) {
    setEditGuideImages((items) => items.filter((_, i) => i !== index));
  }

  function clearEditGuides() {
    setEditGuideImages([]);
  }

  function removeCrossBorderMainRef(index: number) {
    setCrossBorderMainRefs((items) => items.filter((_, i) => i !== index));
  }

  function clearCrossBorderMainRefs() {
    setCrossBorderMainRefs([]);
  }

  function removeCrossBorderAssistRef(index: number) {
    setCrossBorderAssistRefs((items) => items.filter((_, i) => i !== index));
  }

  function clearCrossBorderAssistRefs() {
    setCrossBorderAssistRefs([]);
  }

  function removeCrossBorderMockRef(index: number) {
    setCrossBorderMockRefs((items) => items.filter((_, i) => i !== index));
  }

  function clearCrossBorderMockRefs() {
    setCrossBorderMockRefs([]);
  }

  function toggleBatchSelection(index: number) {
    setSelectedBatchIndexes((items) =>
      items.includes(index) ? items.filter((item) => item !== index) : [...items, index].sort((a, b) => a - b)
    );
  }

  function selectAllBatch() {
    setSelectedBatchIndexes(batchSlots.map((_, index) => index));
  }

  function clearBatchSelection() {
    setSelectedBatchIndexes([]);
  }

  function applyAnnotationDirectToEdit(targetImage: RefImage, guideImages: RefImage[], note?: string) {
    handleTabChange('edit');
    setEditTargetImages([targetImage]);
    setEditGuideImages(guideImages || []);
    setEditPrompt(
      note?.trim() ||
        '请基于待修改图片进行局部修改，重点处理我圈选、箭头或文字标注的位置。保持主体不变，仅替换或调整指定区域。'
    );
    setStatus('已把标注图和参考图带入局部修改模式。');
  }

  async function generateSelectedBatch(indexes?: number[]) {
    const activeIndexes = Array.isArray(indexes) && indexes.length ? indexes : selectedBatchIndexes;

    if (!activeIndexes.length) {
      setStatus('请先勾选要生成的图位。');
      return;
    }

    await generate('batch', activeIndexes);
  }

  function clearReverseImage() {
    setReverseImage(null);
  }

  function clearCrossBorderImage() {
    setCrossBorderImage(null);
  }

  function getSelectedCrossBorderTemplate() {
    return (
      crossBorderTemplates.find((item) => item.id === crossBorderTemplateId) ||
      crossBorderTemplates[0] ||
      null
    );
  }

  function applyCrossBorderTemplate(templateId: string) {
    const template = crossBorderTemplates.find((item) => item.id === templateId);
    setCrossBorderTemplateId(templateId);
    if (!template) return;
    setCrossBorderNegativePrompt(template.negative_prompt || '');
    setCrossBorderImageCount(Number(template.default_image_count || 1));
    setCrossBorderPlanCount((current) => current || 5);
    setCrossBorderImageRatio(template.default_image_ratio || '1:1');
    setCrossBorderImageSize(template.default_image_size || '1024x1024');
  }

  function buildCrossBorderPlanSeed(mock: RefImage | null, index: number): CrossBorderPlan {
    const name = `方案 ${index + 1}`;
    const description = mock
      ? '学习这张竞品图的构图、视角、场景、打光与卖点呈现，产品主体替换为我的商品主图产品。'
      : '根据商品主参考图和辅助参考图生成一张跨境商品图。';

    return {
      id: `cross-plan-${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`,
      name,
      referenceName: mock ? `模仿图 ${index + 1}` : '无模仿图',
      referenceImage: mock?.base64 || '',
      description,
      prompt: '',
      promptDraft: '',
      ratio: crossBorderImageRatio,
      size: crossBorderImageSize,
      status: 'draft',
      resultImages: [],
    };
  }

  function normalizeImages(json: any): Result[] {
    const failed = Array.isArray(json?.failed)
      ? json.failed
          .map((item: any, index: number) => ({
            url: '',
            label: item?.label || `生成结果 ${index + 1}`,
            failed: true,
            error: sanitizeUpstreamErrorMessage(item?.error || item?.label, '生成失败，未返回图片'),
          }))
          .filter((item: Result) => item.error || item.label)
      : [];
    const normalized = normalizeImageResults(json);
    if (normalized.length || failed.length) return [...normalized, ...failed];

    const rawImages = json?.images || [];

    if (Array.isArray(rawImages) && rawImages.length > 0) {
      return rawImages
        .map((item: any, index: number) => {
          if (typeof item === 'string') {
            return {
              url: item,
              label: `生成结果 ${index + 1}`,
            };
          }

          return {
            url: item.url || item.image_url || item.result_url || '',
            label: item.label || item.revised_prompt || `生成结果 ${index + 1}`,
            revised_prompt: item.revised_prompt,
            failed: item.failed,
            error: item.error ? sanitizeUpstreamErrorMessage(item.error, '生成失败，未返回图片') : undefined,
          };
        })
        .filter((item: Result) => item.url || item.failed);
    }

    const singleUrl = json?.image_url || json?.result_url || json?.url;

    if (singleUrl) {
      return [
        {
          url: singleUrl,
          label: json?.message || '生成结果 1',
        },
      ];
    }

    return [];
  }

  function addImagesToBoard(images: Result[], sourcePrompt: string) {
    if (!images.length) return;

    setBoardItems((items) => {
      const nextItems = [...items];

      images.forEach((img, index) => {
        const order = nextItems.length;
        const col = order % 4;
        const row = Math.floor(order / 4);

        nextItems.push({
          id: `${Date.now()}-${Math.random().toString(16).slice(2)}-${index}`,
          url: img.url,
          title: img.label || img.revised_prompt || `生成结果 ${order + 1}`,
          note: img.failed ? img.error || img.label || '生成失败，未返回图片' : sourcePrompt,
          x: 70 + col * 320,
          y: 70 + row * 420,
          width: 280,
          type: 'generated',
          status: img.failed ? 'error' : 'done',
          errorText: img.failed ? img.error || img.label || '生成失败，未返回图片' : '',
        });
      });

      return nextItems;
    });
  }

  function appendPendingBoardItems(count: number, labels: string[], sourcePrompt: string, regenParams?: RegenParams) {
    if (!count) return [] as string[];

    const ids = Array.from({ length: count }, (_, index) => {
      return `pending-${Date.now()}-${index}-${Math.random().toString(16).slice(2)}`;
    });

    setBoardItems((items) => {
      const nextItems = [...items];

      ids.forEach((id, index) => {
        const order = nextItems.length;
        const col = order % 4;
        const row = Math.floor(order / 4);

        nextItems.push({
          id,
          url: '',
          title: labels[index] || `图${index + 1}`,
          note: sourcePrompt || '正在生成，请稍候...',
          x: 70 + col * 320,
          y: 70 + row * 420,
          width: 280,
          type: 'generated',
          status: 'pending',
          model: regenParams?.model,
          regenParams,
        });
      });

      return nextItems;
    });

    return ids;
  }

  function buildRegenParamsFromBody(body: any): RegenParams {
    const rawModule = String(body.module || body.mode || 'image_to_image');
    const moduleName = (
      rawModule === 'batch' || rawModule === 'edit' || rawModule === 'cross_border' ? rawModule : 'image_to_image'
    ) as RegenParams['module'];

    return {
      module: moduleName,
      provider: body.provider || provider,
      model: body.model || model,
      prompt: body.prompt || '',
      negativePrompt: body.negativePrompt || '',
      imageRatio: body.imageRatio || '1:1',
      imageSize: body.imageSize || '1024x1024',
      references: Array.isArray(body.references) ? body.references : [],
      editGuides: Array.isArray(body.editGuides) ? body.editGuides : [],
      requestBody: { ...body, imageCount: 1 },
    };
  }

  function attachTaskRegenParams(tasks: Array<{ id: string; body: any }>) {
    if (!tasks.length) return;
    const regenById = new Map(tasks.map((task) => [task.id, buildRegenParamsFromBody(task.body)]));
    setBoardItems((items) =>
      items.map((item) => {
        const regenParams = regenById.get(item.id);
        return regenParams ? { ...item, model: regenParams.model, regenParams } : item;
      })
    );
  }

  function buildRequestBodyFromRegenParams(regenParams: RegenParams) {
    if (regenParams.requestBody && typeof regenParams.requestBody === 'object') {
      return { ...regenParams.requestBody, imageCount: 1 };
    }

    return {
      module: regenParams.module,
      mode: regenParams.module,
      provider: regenParams.provider || provider,
      model: regenParams.model,
      prompt: regenParams.prompt,
      negativePrompt: regenParams.negativePrompt || '',
      imageCount: 1,
      imageRatio: regenParams.imageRatio || '1:1',
      imageSize: regenParams.imageSize || '1024x1024',
      references: regenParams.references || [],
      editGuides: regenParams.editGuides || [],
    };
  }

  function markPendingBoardItemsRetrying(ids: string[], attempt: number) {
    if (!ids.length) return;
    const message = `重试中(第${attempt}次)…`;
    setBoardItems((items) =>
      items.map((item) =>
        ids.includes(item.id)
          ? {
              ...item,
              status: 'pending',
              title: message,
              note: message,
              errorText: '',
            }
          : item
      )
    );
  }

  function fillPendingBoardItems(ids: string[], images: Result[], sourcePrompt: string) {
    setBoardItems((items) => {
      return items.map((item) => {
        const hitIndex = ids.indexOf(item.id);

        if (hitIndex === -1) return item;

        const img = images[hitIndex];

        if (!img || img.failed || !img.url) {
          const message = sanitizeUpstreamErrorMessage(img?.error || img?.label, '接口未返回这一张图片');
          return {
            ...item,
            status: 'error',
            errorText: message,
            note: message,
          };
        }

        return {
          ...item,
          url: img.url,
          title: img.label || img.revised_prompt || item.title,
          note: sourcePrompt || item.note,
          status: 'done',
          errorText: '',
        };
      });
    });

    if (images.length > ids.length) {
      addImagesToBoard(images.slice(ids.length), sourcePrompt);
    }
  }

  function markPendingBoardItemsError(ids: string[], message: string) {
    if (!ids.length) return;
    const safeMessage = sanitizeUpstreamErrorMessage(message);

    setBoardItems((items) =>
      items.map((item) =>
        ids.includes(item.id)
          ? {
              ...item,
              status: 'error',
              errorText: safeMessage,
              note: safeMessage,
            }
          : item
      )
    );
  }

  // 通用「有限并发」遍历：保持原顺序返回结果，控制同时发出的请求数。
  async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T, index: number) => Promise<R>): Promise<R[]> {
    const results = new Array<R>(items.length);
    let cursor = 0;
    async function run() {
      while (true) {
        const i = cursor++;
        if (i >= items.length) return;
        results[i] = await worker(items[i], i);
      }
    }
    const n = Math.min(Math.max(1, limit), Math.max(1, items.length));
    await Promise.all(Array.from({ length: n }, () => run()));
    return results;
  }

  // ===== 前端逐张并发出图：每张图一个独立请求，哪张先回哪张先显示 =====
  // 这样每个 HTTP 请求都很短（只出一张图），远低于任何反向代理的超时阈值，
  // 从根上消除「整批塞进一个长请求」导致的网关 502；某张失败也只影响那一张。
  async function fetchOneImage(reqBody: any, useToken: string, timeoutMs = 70000): Promise<Result[]> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${useToken}` },
        body: JSON.stringify(reqBody),
        signal: controller.signal,
      });
      let json: any = null;
      try { json = await res.json(); } catch { json = null; }
      if (!res.ok) {
        const message = sanitizeUpstreamErrorMessage(
          json?.error || json?.message || json?.errors?.[0] || json?.failed?.[0]?.error || summarizeImageResponseError(json),
          `生成失败，HTTP ${res.status}`
        );
        const error = new Error(message) as Error & { status?: number; body?: any };
        error.status = res.status;
        error.body = json;
        throw error;
      }
      const images = normalizeImages(json);
      if (!images.length) {
        const detail = summarizeImageResponseError(json);
        const error = new Error(
          sanitizeUpstreamErrorMessage(
            detail ? `接口已返回，但没有拿到图片：${detail}` : '接口已返回，但没有拿到图片。'
          )
        ) as Error & { status?: number; body?: any };
        error.status = 502;
        error.body = json;
        throw error;
      }
      return images;
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        const timeoutError = new Error('这张图等待超时，可点「重新生成」单独补出。') as Error & { status?: number };
        timeoutError.name = 'AbortError';
        timeoutError.status = 504;
        throw timeoutError;
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchOneImageWithRetry(
    task: { id: string; body: any; sourcePrompt: string },
    useToken: string,
    timeoutMs = 70000
  ): Promise<Result[]> {
    const retryLimit = getClientImageRetryLimit();
    let lastError: unknown = null;

    for (let attempt = 0; attempt <= retryLimit; attempt++) {
      if (attempt > 0) {
        markPendingBoardItemsRetrying([task.id], attempt);
        setStatus(`出图失败，正在自动重试第 ${attempt} 次…`);
        await new Promise((resolve) => setTimeout(resolve, getImageRetryDelayMs(attempt)));
      }

      try {
        const attemptBody = { ...task.body, allowProviderFallback: attempt >= retryLimit };
        return await fetchOneImage(attemptBody, useToken, timeoutMs);
      } catch (err: any) {
        lastError = err;
        if (attempt >= retryLimit || !isRetryableImageError(err)) break;
      }
    }

    throw new Error(sanitizeUpstreamErrorMessage(lastError));
  }

  // 把若干「单图任务」用有限并发跑完：每个任务对应画板上一个占位框，
  // 成功就立即回填那一张、失败只标记那一张。clientConcurrency 控制前端同时发几路；
  // 真正打到云雾的并发由后端「全局闸门」统一限制，这里铺多了也只是排队等待。
  async function runImageTasks(
    tasks: Array<{ id: string; body: any; sourcePrompt: string }>,
    useToken: string,
    clientConcurrency = getClientImageConcurrency()
  ): Promise<{ ok: number; fail: number; total: number; images: Result[] }> {
    const total = tasks.length;
    let okCount = 0;
    let failCount = 0;
    const collected: Result[] = [];
    let cursor = 0;

    async function worker() {
      while (true) {
        const i = cursor++;
        if (i >= tasks.length) return;
        const task = tasks[i];
        try {
          const images = await fetchOneImageWithRetry(task, useToken);
          if (images.length) {
            fillPendingBoardItems([task.id], images, task.sourcePrompt);
            collected.push(...images);
            okCount++;
          } else {
            markPendingBoardItemsError([task.id], '接口已返回，但没有拿到这张图片。');
            failCount++;
          }
        } catch (err: any) {
          markPendingBoardItemsError([task.id], err?.message || String(err));
          failCount++;
        } finally {
          setStatus(`出图中… 已完成 ${okCount + failCount}/${total}（成功 ${okCount}）`);
        }
      }
    }

    const n = Math.min(Math.max(1, clientConcurrency), Math.max(1, tasks.length));
    await Promise.all(Array.from({ length: n }, () => worker()));
    return { ok: okCount, fail: failCount, total, images: collected };
  }

  async function generate(module: 'image_to_image' | 'batch' | 'edit', batchIndexes?: number[]) {
    // 防止快速连续点击发起多轮重叠生成
    if (generatingRef.current) {
      setStatus('已有生成任务正在进行中，请等待完成后再操作。');
      return;
    }

    let pendingIds: string[] = [];

    try {
      if (!token) {
        setStatus('登录 token 为空，请退出后重新登录。');
        return;
      }

      generatingRef.current = true;
      setStatus('生成中...');

      const body: any = {
        module,
        mode: module,
        model,
        prompt: globalPrompt,
        negativePrompt,
        imageCount,
        imageRatio,
        imageSize,
        references: [],
      };

      let pendingLabels: string[] = [];

      if (module === 'image_to_image') {
        body.references = commonRefs.map((item) => item.base64);

        if (commonRefs.length > 0) {
          // 多图按 imageCount 1-1 对应：第 i 张生成图用 references[i % refCount]
          pendingLabels = Array.from({ length: imageCount }, (_, i) => {
            const refIdx = i % commonRefs.length;
            const refName = commonRefs[refIdx].name || `参考图${refIdx + 1}`;
            return `第 ${i + 1}/${imageCount} 张（参考${refIdx + 1}：${refName}）`;
          });
        } else {
          pendingLabels = Array.from({ length: imageCount }, (_, index) => `生成图 ${index + 1}/${imageCount}`);
        }
      }

      if (module === 'edit') {
        // 待修改图：editTargets[i] 按顺序独立修改成 1 张
        // 辅助参考图：editGuides 每个任务都附上
        const targetImages = editTargetImages.length ? editTargetImages : editRefs;
        const guideImages = editGuideImages;
        const markedInstruction =
          targetImages.length || guideImages.length
            ? '【标注/参考说明】如待修改图或参考图中存在红圈、箭头、矩形框、画笔或文字标注，请重点修改被标注的位置；未标注区域尽量保持不变。'
            : '';

        body.prompt = `${markedInstruction}

【局部修改要求】
${editPrompt}`.trim();

        // 关键改动：editTargets / editGuides 分开传，让后端按顺序 1-1 修改
        body.editTargets = targetImages.map((item) => item.base64);
        body.editGuides = guideImages.map((item) => item.base64);
        body.references = []; // 兼容字段，留空

        if (targetImages.length > 0) {
          pendingLabels = targetImages.map(
            (item, i) => `局部修改 ${i + 1}/${targetImages.length}（${item.name || `图${i + 1}`}）`
          );
        } else {
          pendingLabels = ['局部修改 1'];
        }
      }

      if (module === 'batch') {
        body.prompt = ''; // 批量定向不用全局主提示词，避免图生图填过的残留作为兜底
        const activeIndexes = Array.isArray(batchIndexes) && batchIndexes.length ? batchIndexes : selectedBatchIndexes;

        body.batchSlots = batchSlots
          .map((slot, index) => ({
            index: index + 1,
            name: slot.name,
            prompt: `【${slot.name}单独要求】
${slot.prompt}`.trim(),
            reference: slot.base64,
            selected: activeIndexes.includes(index),
          }))
          .filter((slot) => slot.selected && (slot.prompt || slot.reference));

        if (!body.batchSlots.length) {
          setStatus('当前没有可生成的批量图位，请先勾选图位，并填写对应指令或上传参考图。');
          return;
        }

        pendingLabels = body.batchSlots.map((slot: any, index: number) => slot.name || `图位 ${index + 1}`);
      }

      const expectedCount = Math.max(1, pendingLabels.length);
      const regenParams: RegenParams = {
        module,
        provider,
        model: body.model,
        prompt: body.prompt,
        negativePrompt: body.negativePrompt,
        imageRatio: body.imageRatio,
        imageSize: body.imageSize,
        references: body.references,
        editGuides: body.editGuides,
      };
      pendingIds = appendPendingBoardItems(expectedCount, pendingLabels, '正在生成，请稍候...', regenParams);

      // —— 拆成「一张图一个请求」，逐张并发出图、逐张回填画板 ——
      const sourcePrompt = body.prompt || globalPrompt;
      const baseBody = {
        mode: module,
        provider,
        model: body.model,
        negativePrompt: body.negativePrompt,
        imageRatio: body.imageRatio,
        imageSize: body.imageSize,
        imageCount: 1,
      };
      let tasks: Array<{ id: string; body: any; sourcePrompt: string }> = [];

      if (module === 'image_to_image') {
        const refs: string[] = body.references || [];
        tasks = pendingIds.map((id, i) => ({
          id,
          sourcePrompt,
          body: {
            ...baseBody,
            module: 'image_to_image',
            prompt: body.prompt,
            references: refs.length ? [refs[i % refs.length]] : [],
          },
        }));
      } else if (module === 'edit') {
        const targets: string[] = body.editTargets || [];
        tasks = pendingIds.map((id, i) => ({
          id,
          sourcePrompt,
          body: {
            ...baseBody,
            module: 'edit',
            prompt: body.prompt,
            editTargets: [targets[i]],
            editGuides: body.editGuides || [],
            references: [],
          },
        }));
      } else {
        // batch：每个图位一个请求
        const slots: any[] = body.batchSlots || [];
        tasks = pendingIds.map((id, i) => ({
          id,
          sourcePrompt,
          body: { ...baseBody, module: 'batch', prompt: '', batchSlots: [slots[i]] },
        }));
      }

      attachTaskRegenParams(tasks);
      const r = await runImageTasks(tasks, token);
      setStatus(r.ok ? `完成：成功 ${r.ok}/${r.total} 张，已放入画板` : '本次出图全部失败，请检查参考图或稍后重试。');
      await loadHistory();
    } catch (err: any) {
      const message = `生成失败：${err?.message || String(err)}`;
      markPendingBoardItemsError(pendingIds, message);
      setStatus(message);
    } finally {
      generatingRef.current = false;
    }
  }

  async function reversePrompt() {
    if (generatingRef.current) {
      setStatus('已有任务正在进行中，请等待完成后再操作。');
      return;
    }

    try {
      if (!token) {
        setStatus('登录 token 为空，请退出后重新登录。');
        return;
      }

      if (!reverseImage?.base64) {
        setStatus('请先上传图片');
        return;
      }

      generatingRef.current = true;
      setStatus('反推中...');

      const visionImage = await shrinkImageForReverse(reverseImage.base64);
      const res = await fetch('/api/reverse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          imageBase64: visionImage,
          instructionTemplate: reverseTemplate,
          model,
        }),
      });

      let json: any = null;

      try {
        json = await res.json();
      } catch {
        json = null;
      }

      if (!res.ok) {
        setStatus(json?.error || `反推失败，HTTP ${res.status}`);
        return;
      }

      setReverseOutput(json?.prompt || '');
      setStatus('反推完成');
      await loadHistory();
    } catch (err: any) {
      setStatus(`反推失败：${err?.message || String(err)}`);
    } finally {
      generatingRef.current = false;
    }
  }

  async function generateCrossBorderPrompt() {
    if (generatingRef.current) {
      setStatus('已有任务正在进行中，请等待完成后再操作。');
      return;
    }

    try {
      if (!token) {
        setStatus('登录 token 为空，请退出后重新登录。');
        return;
      }

      if (!crossBorderImage?.base64) {
        setStatus('请先上传跨境图片专区的产品图。');
        return;
      }

      generatingRef.current = true;

      const template = getSelectedCrossBorderTemplate();
      if (!template) {
        setStatus('还没有可用的跨境图片模板，请联系管理员到后台新增。');
        return;
      }

      setStatus('正在按后台模板分析图片并生成跨境生图指令...');

      const instructionTemplate = [
        template.prompt_template,
        crossBorderExtra.trim() ? `\n【前台补充要求】\n${crossBorderExtra.trim()}` : '',
        '\n【输出格式】只输出最终生图提示词文本，不要解释过程。',
      ]
        .filter(Boolean)
        .join('\n');

      const visionImage = await shrinkImageForReverse(crossBorderImage.base64);
      const res = await fetch('/api/reverse', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          imageBase64: visionImage,
          instructionTemplate,
          model: crossBorderPromptModel,
        }),
      });

      const json = await res.json().catch(() => null);

      if (!res.ok) {
        setStatus(json?.error || `跨境指令生成失败，HTTP ${res.status}`);
        return;
      }

      setCrossBorderPrompt(json?.prompt || '');
      setStatus('跨境生图指令已生成，可直接编辑后生图。');
      await loadHistory();
    } catch (err: any) {
      setStatus(`跨境指令生成失败：${err?.message || String(err)}`);
    } finally {
      generatingRef.current = false;
    }
  }

  async function generateCrossBorderImages() {
    if (generatingRef.current) {
      setStatus('已有生成任务正在进行中，请等待完成后再操作。');
      return;
    }

    let pendingIds: string[] = [];

    try {
      if (!token) {
        setStatus('登录 token 为空，请退出后重新登录。');
        return;
      }

      generatingRef.current = true;

      const prompt = crossBorderPrompt.trim();
      if (!prompt) {
        setStatus('请先生成或填写跨境生图指令。');
        return;
      }

      const template = getSelectedCrossBorderTemplate();
      const count = Math.max(1, Math.min(10, Number(crossBorderImageCount || 1)));
      const pendingLabels = Array.from({ length: count }, (_, index) => `跨境商品图 ${index + 1}/${count}`);
      const regenParams: RegenParams = {
        module: 'cross_border',
        provider,
        model: crossBorderImageModel,
        prompt,
        negativePrompt: crossBorderNegativePrompt,
        imageRatio: crossBorderImageRatio,
        imageSize: crossBorderImageSize,
        references: crossBorderMainRefs.map((item) => item.base64),
        editGuides: crossBorderAssistRefs.map((item) => item.base64),
      };
      pendingIds = appendPendingBoardItems(count, pendingLabels, prompt, regenParams);
      setStatus('正在生成跨境商品图...');

      const tasks = pendingIds.map((id) => ({
        id,
        sourcePrompt: prompt,
        body: {
          module: 'cross_border',
          mode: 'cross_border',
          provider,
          model: crossBorderImageModel,
          prompt,
          negativePrompt: crossBorderNegativePrompt,
          imageCount: 1,
          imageRatio: crossBorderImageRatio,
          imageSize: crossBorderImageSize,
          references: crossBorderImage?.base64 ? [crossBorderImage.base64] : [],
          templateId: template?.id || null,
          templateName: template?.name || '',
        },
      }));

      attachTaskRegenParams(tasks);
      const r = await runImageTasks(tasks, token);
      setStatus(r.ok ? `跨境商品图完成：成功 ${r.ok}/${r.total} 张，已放入画板` : '本次跨境出图全部失败，请稍后重试。');
      await loadHistory();
    } catch (err: any) {
      const message = `跨境图片生成失败：${err?.message || String(err)}`;
      markPendingBoardItemsError(pendingIds, message);
      setStatus(message);
    } finally {
      generatingRef.current = false;
    }
  }

  async function startCrossBorderDesign() {
    if (generatingRef.current) {
      setStatus('已有任务正在进行中，请等待完成后再操作。');
      return;
    }

    try {
      // 批量生成耗时较长，先主动获取最新 token，避免中途/旧 token 过期导致 "token is expired"
      const freshToken = (await getFreshToken()) || token;
      if (!freshToken) {
        setStatus('登录已过期，请退出后重新登录。');
        return;
      }

      if (!crossBorderMainRefs.length) {
        setStatus('请先上传商品主参考图。');
        return;
      }

      generatingRef.current = true;

      setCrossBorderDesignRunning(true);
      setCrossBorderRunningMessage('正在生成方案，请稍候...');
      // 新的一批方案：生成新批次 id（用于历史方案），并切回"不显示结果"的编辑态
      setCrossBorderBatchId(`batch-${Date.now()}-${Math.random().toString(16).slice(2)}`);
      setPlanModalShowResults(false);
      setCrossBorderPlanModalOpen(true);

      const template = getSelectedCrossBorderTemplate();
      if (!template) {
        setStatus('还没有可用的跨境图片模板，请联系管理员到后台新增。');
        setCrossBorderDesignRunning(false);
        setCrossBorderRunningMessage('');
        return;
      }

      // ========== 方案数量逻辑修复 ==========
      // 正确逻辑：模仿套图 = 要模仿的竞品图，传几张就生成几个方案，每个方案对应一张竞品图。
      // 只有在完全没传模仿套图时，才退回用手选的「方案数量」作为兜底（此时没有特定竞品图可模仿）。
      let nextPlans: CrossBorderPlan[];
      if (crossBorderMockRefs.length > 0) {
        nextPlans = crossBorderMockRefs.map((mock, index) => buildCrossBorderPlanSeed(mock, index));
      } else {
        const planCount = Math.max(1, Math.min(10, Number(crossBorderPlanCount || 5)));
        nextPlans = Array.from({ length: planCount }, (_, index) => buildCrossBorderPlanSeed(null, index));
      }
      setCrossBorderPlans(nextPlans);

      const baseProductInfo = crossBorderProductInfo.trim() || '请根据上传的商品主参考图和辅助参考图，生成跨境电商商品图。';
      const templatePrompt = template.prompt_template;
      const supplement = crossBorderExtra.trim();

      // 跨境专用 system prompt：内容主导权交给后台模板（在 user 指令里），
      // 这里只兜底两条不能错的红线 + 基本输出要求。
      const crossBorderSystemPrompt = [
        '你是跨境电商图片生成提示词工程师。请严格遵循用户提供的【指令模板】来生成提示词，模板要求什么风格、什么结构、强调什么，就照做。',
        '',
        '【必须遵守的红线（最高优先级，不可违背）】',
        '1. 产品主体（形状、结构、颜色、材质、品牌标识、比例）必须严格以【我的产品图】为准，绝对不能画成竞品图里的产品。',
        '2. 当提供了【要模仿的竞品图】时，只模仿它的构图、视角、布局、场景、道具、打光、卖点呈现方式，产品本身仍必须是我的产品。',
        '',
        '【输出】只输出最终可直接用于 AI 生图的中文提示词文本，不要解释过程、不要前言、不要 Markdown 标题。',
        '其余所有内容（输出结构、风格、强调重点等）完全遵循用户的指令模板，不要套用固定模板。',
      ].join('\n');

      // 产品图（我的产品）：主图 + 辅助图，固定放在图片数组前面
      const productImages = [
        ...crossBorderMainRefs.map((item) => item.base64),
        ...crossBorderAssistRefs.map((item) => item.base64),
      ];
      // 识图专用压缩副本（出图仍用上面的原图 productImages，不受影响）
      const productImagesForVision = await Promise.all(
        productImages.map((b) => shrinkImageForReverse(b))
      );

      const generated = await mapLimit(
        nextPlans,
        getClientImageConcurrency(),
        async (plan, index) => {
          try {
            // 该方案要模仿的竞品图（一张）。放在图片数组最后一张。
            const mockImage = plan.referenceImage;
            const hasMock = Boolean(mockImage);
            const mockImageForVision = hasMock ? await shrinkImageForReverse(mockImage) : '';

            // 明确告诉 AI 图片顺序（哪些是产品、哪张是竞品）。红线约束已放在 system prompt。
            const imageGuide = hasMock
              ? [
                  '【图片说明】',
                  `本次共 ${productImages.length + 1} 张图：前 ${productImages.length} 张是【我的产品图】（商品主图+辅助图），最后 1 张是【要模仿的竞品图】。`,
                  '每张竞品图的构图不同，请只针对当前这一张竞品图来描述。',
                ].join('\n')
              : [
                  '【图片说明】',
                  `本次共 ${productImages.length} 张【我的产品图】（商品主图+辅助图）。`,
                ].join('\n');

            const instructionTemplate = [
              templatePrompt,
              '',
              imageGuide,
              '',
              `【商品基础要求】${baseProductInfo}`,
              supplement ? `【前台补充要求】${supplement}` : '',
              '',
              '【输出格式】只输出最终生图提示词文本，不要解释过程。',
            ]
              .filter(Boolean)
              .join('\n');

            const res = await fetch('/api/reverse', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${freshToken}`,
              },
              body: JSON.stringify({
                imageBase64: productImagesForVision[0] || crossBorderMainRefs[0].base64,
                images: [
                  ...productImagesForVision,
                  ...(hasMock ? [mockImageForVision] : []),
                ],
                instructionTemplate,
                systemPrompt: crossBorderSystemPrompt,
                model: crossBorderPromptModel,
              }),
            });

            const json = await res.json().catch(() => null);
            if (!res.ok) {
              throw new Error(json?.error || `方案 ${index + 1} 生成失败，HTTP ${res.status}`);
            }

            return {
              ...plan,
              prompt: json?.prompt || '',
              promptDraft: json?.prompt || '',
              status: 'done' as const,
            };
          } catch (err: any) {
            return {
              ...plan,
              prompt: '',
              promptDraft: '',
              status: 'error' as const,
              errorText: err?.message || String(err),
            };
          }
        }
      );

      setCrossBorderPlans(generated);
      setCrossBorderRunningMessage('方案已生成，请打开方案检查是否符合要求。');
      setStatus('跨境方案生成完成。');
      await loadHistory();
    } catch (err: any) {
      setStatus(`开始设计失败：${err?.message || String(err)}`);
    } finally {
      setCrossBorderDesignRunning(false);
      generatingRef.current = false;
    }
  }

  // 提取「出图所需参数」：count、prompt、占位标签、regenParams。
  // 供单方案出图和「一键全部出图（先一次性加全部占位框）」共用，保证两处逻辑一致。
  function buildCrossBorderRunParams(plan: CrossBorderPlan) {
    const count = Math.max(1, Math.min(10, Number(crossBorderImageCount || 1)));
    const prompt = plan.promptDraft.trim() || plan.prompt.trim();
    const pendingLabels = Array.from({ length: count }, (_, index) => `${plan.name} ${index + 1}/${count}`);
    const regenParams: RegenParams = {
      module: 'cross_border',
      provider,
      model: crossBorderImageModel,
      prompt,
      negativePrompt: crossBorderNegativePrompt,
      imageRatio: plan.ratio || crossBorderImageRatio,
      imageSize: plan.size || crossBorderImageSize,
      references: [
        ...crossBorderMainRefs.map((item) => item.base64),
        ...(plan.customReference ? [plan.customReference] : []),
      ],
      editGuides: crossBorderAssistRefs.map((item) => item.base64),
    };
    return { count, prompt, pendingLabels, regenParams };
  }

  async function runCrossBorderPlan(
    planId: string,
    planSnapshot?: CrossBorderPlan,
    overrideToken?: string,
    presetPendingIds?: string[]
  ) {
    const plan = planSnapshot || crossBorderPlans.find((item) => item.id === planId);
    if (!plan) return;

    // 单方案出图也受全局锁保护（一键全部出图已在 runAllCrossBorderPlans 入口处受 mapLimit 控制并发）。
    // 仅当外部未传入 overrideToken（即单独点击方案出图）时才检查锁，避免 block mapLimit 内部的并发执行。
    if (!overrideToken && generatingRef.current) {
      setStatus('已有生成任务正在进行中，请等待完成后再操作。');
      return;
    }

    try {
      const useToken = overrideToken || token;
      if (!useToken) {
        setStatus('登录 token 为空，请退出后重新登录。');
        return;
      }

      if (!overrideToken) generatingRef.current = true;

      const { count, prompt, pendingLabels, regenParams } = buildCrossBorderRunParams(plan);
      if (!prompt) {
        setStatus('请先在方案里生成或填写指令。');
        return;
      }

      setCrossBorderPlans((items) =>
        items.map((item) => (item.id === planId ? { ...item, status: 'running', errorText: '' } : item))
      );

      // 一键全部出图时占位框已在外部一次性加好（presetPendingIds）；单方案出图则在这里加。
      const pendingIds = presetPendingIds?.length
        ? presetPendingIds
        : appendPendingBoardItems(count, pendingLabels, prompt, regenParams);

      const tasks = pendingIds.map((id) => ({
        id,
        sourcePrompt: prompt,
        body: {
          module: 'cross_border',
          mode: 'cross_border',
          provider,
          model: crossBorderImageModel,
          prompt,
          negativePrompt: crossBorderNegativePrompt,
          imageCount: 1,
          imageRatio: plan.ratio || crossBorderImageRatio,
          imageSize: plan.size || crossBorderImageSize,
          references: [
            ...crossBorderMainRefs.map((item) => item.base64),
            ...(plan.customReference ? [plan.customReference] : []),
          ],
          editGuides: crossBorderAssistRefs.map((item) => item.base64),
          templateId: getSelectedCrossBorderTemplate()?.id || null,
          templateName: getSelectedCrossBorderTemplate()?.name || '',
          planId,
          planName: plan.name,
        },
      }));

      attachTaskRegenParams(tasks);
      const r = await runImageTasks(tasks, useToken);
      if (r.ok) {
        setCrossBorderPlans((items) =>
          items.map((item) =>
            item.id === planId ? { ...item, status: 'done', resultImages: r.images, errorText: '' } : item
          )
        );
        setStatus(`方案 ${plan.name} 完成：成功 ${r.ok}/${r.total} 张`);
      } else {
        const message = '本方案全部出图失败，请稍后重试。';
        setCrossBorderPlans((items) =>
          items.map((item) => (item.id === planId ? { ...item, status: 'error', errorText: message } : item))
        );
        setStatus(message);
      }
      await loadHistory();
    } catch (err: any) {
      const message = `方案执行失败：${err?.message || String(err)}`;
      setCrossBorderPlans((items) =>
        items.map((item) => (item.id === planId ? { ...item, status: 'error', errorText: message } : item))
      );
      setStatus(message);
    } finally {
      if (!overrideToken) generatingRef.current = false;
    }
  }

  // 一键全部出图：所有有指令、不在运行中的方案「一起」出图。
  // 用有限并发（同时 3 个方案），既能全部响应、又不会一次太多请求把上游打挂。
  // 关键：把方案快照和最新 token 作为参数传进 runCrossBorderPlan，避免 React 闭包陈旧导致只跑第一个。
  async function runAllCrossBorderPlans() {
    const freshToken = (await getFreshToken()) || token;
    if (!freshToken) {
      setStatus('登录已过期，请退出后重新登录。');
      return;
    }

    const targets = crossBorderPlans.filter(
      (p) => p.status !== 'running' && (p.promptDraft.trim() || p.prompt.trim())
    );
    if (!targets.length) {
      setStatus('没有可出图的方案，请先生成方案指令。');
      return;
    }

    setStatus(`开始批量出图，共 ${targets.length} 个方案（同时进行）...`);

    // ① 先一次性把所有方案的占位窗口全部加上 —— 点一下就全部出现，不再"先几个、剩下慢慢跳出来"
    const pendingMap = new Map<string, string[]>();
    targets.forEach((plan) => {
      const { count, prompt, pendingLabels, regenParams } = buildCrossBorderRunParams(plan);
      if (!prompt) return;
      const ids = appendPendingBoardItems(count, pendingLabels, prompt, regenParams);
      pendingMap.set(plan.id, ids);
    });

    // ② 用有限并发出图：既能全部响应，又不会瞬时请求过多被打限流。
    //    后端全局信号量 + 指数退避重试已经能兜底，这里再控制前端扇出进一步降低上游压力。
    await mapLimit(
      targets,
      getClientImageConcurrency(),
      (plan) => runCrossBorderPlan(plan.id, plan, freshToken, pendingMap.get(plan.id))
    );

    setStatus('批量出图完成。');
  }

  // 重新生成：用该图保存的生成参数（regenParams）再出一张，新图追加到画布。
  async function regenerateBoardItem(item: BoardItem) {
    if (generatingRef.current) {
      setStatus('已有任务正在进行中，请等待完成后再操作。');
      return;
    }

    const rp = item.regenParams;
    if (!rp) {
      setStatus('这张图没有保存生成参数，无法重新生成（导入的图不支持）。');
      return;
    }

    const freshToken = (await getFreshToken()) || token;
    if (!freshToken) {
      setStatus('登录已过期，请退出后重新登录。');
      return;
    }

    generatingRef.current = true;
    const pendingIds = appendPendingBoardItems(1, [`重新生成：${item.title}`], rp.prompt, rp);
    setStatus('正在重新生成...');

    try {
      const tasks = [
        {
          id: pendingIds[0],
          sourcePrompt: rp.prompt,
          body: buildRequestBodyFromRegenParams(rp),
        },
      ];

      attachTaskRegenParams(tasks);
      const r = await runImageTasks(tasks, freshToken, 1);
      setStatus(r.ok ? '重新生成完成。' : '重新生成失败，请稍后再试。');
      await loadHistory();
    } catch (err: any) {
      const message = `重新生成失败：${err?.message || String(err)}`;
      markPendingBoardItemsError(pendingIds, message);
      setStatus(message);
    } finally {
      generatingRef.current = false;
    }
  }

  async function retryFailedBoardItems() {
    if (generatingRef.current || retryingFailedImages) {
      setStatus('已有生成任务正在进行中，请等待完成后再操作。');
      return;
    }

    const failedItems = boardItems.filter(
      (item): item is BoardItem & { regenParams: RegenParams } => item.status === 'error' && Boolean(item.regenParams)
    );

    if (!failedItems.length) {
      setStatus('当前没有可重试的失败图。');
      return;
    }

    const freshToken = (await getFreshToken()) || token;
    if (!freshToken) {
      setStatus('登录已过期，请退出后重新登录。');
      return;
    }

    const ids = failedItems.map((item) => item.id);
    generatingRef.current = true;
    setRetryingFailedImages(true);
    setStatus(`正在重试 ${ids.length} 张失败图...`);
    setBoardItems((items) =>
      items.map((item) =>
        ids.includes(item.id)
          ? {
              ...item,
              status: 'pending',
              note: '正在重试失败图...',
              errorText: '',
            }
          : item
      )
    );

    try {
      const tasks = failedItems.map((item) => ({
        id: item.id,
        sourcePrompt: item.regenParams.prompt,
        body: buildRequestBodyFromRegenParams(item.regenParams),
      }));

      attachTaskRegenParams(tasks);
      const r = await runImageTasks(tasks, freshToken);
      setStatus(
        r.ok
          ? `失败图重试完成：成功 ${r.ok}/${r.total} 张`
          : '失败图重试后仍全部失败，请查看卡片上的失败原因。'
      );
      await loadHistory();
    } catch (err: any) {
      const message = `失败图重试失败：${err?.message || String(err)}`;
      markPendingBoardItemsError(ids, message);
      setStatus(message);
    } finally {
      setRetryingFailedImages(false);
      generatingRef.current = false;
    }
  }

  async function importImagesToBoard(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);

    if (!files.length) return;

    const refs = await Promise.all(
      files.map(async (file) => ({
        name: file.name,
        base64: await fileToBase64(file),
      }))
    );

    setBoardItems((items) => {
      const nextItems = [...items];

      refs.forEach((ref, index) => {
        const order = nextItems.length;
        const col = order % 3;
        const row = Math.floor(order / 3);

        nextItems.push({
          id: `${Date.now()}-import-${Math.random().toString(16).slice(2)}-${index}`,
          url: ref.base64,
          title: ref.name,
          note: '手动导入图片',
          x: 90 + col * 350,
          y: 90 + row * 430,
          width: 300,
          type: 'imported',
        });
      });

      return nextItems;
    });

    e.target.value = '';
  }

  function deleteBoardItem(id: string) {
    setBoardItems((items) => items.filter((item) => item.id !== id));
  }

  function clearBoard() {
    if (!confirm('确定清空当前画布吗？')) return;
    setBoardItems([]);
    setStatus('画布已清空');
  }

  function saveBoard() {
    try {
      // 存储时剔除 regenParams 里的大体积 base64（references/editGuides），
      // 只保留文本参数，避免 localStorage 超容量。
      const slim = boardItems.map((item) =>
        item.regenParams
          ? { ...item, regenParams: { ...item.regenParams, references: [], editGuides: [] } }
          : item
      );
      localStorage.setItem('sanhe-image-board', JSON.stringify(slim));
      setStatus('画布已保存到当前浏览器');
    } catch {
      setStatus('保存失败：图片太多或浏览器空间不足。建议先下载重要图片。');
    }
  }

  function startDrag(event: React.MouseEvent<HTMLDivElement>, item: BoardItem) {
    const target = event.target as HTMLElement;
    if (target.closest('button')) return;

    event.preventDefault();

    setDragging({
      id: item.id,
      startX: event.clientX,
      startY: event.clientY,
      originX: item.x,
      originY: item.y,
    });
  }

  function downloadImage(item: BoardItem) {
    const link = document.createElement('a');
    link.href = item.annotatedUrl || item.url;
    link.download = `${item.title || 'sanhe-image'}.png`;
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // ============ 批量下载（zip 打包） ============
  function toggleBoardSelection(id: string) {
    setSelectedBoardIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllBoardImages() {
    const allDoneIds = boardItems
      .filter((item) => item.status !== 'pending' && item.status !== 'error' && (item.annotatedUrl || item.url))
      .map((item) => item.id);
    setSelectedBoardIds(new Set(allDoneIds));
  }

  function clearBoardSelection() {
    setSelectedBoardIds(new Set());
  }

  async function fetchAsBlob(url: string): Promise<Blob> {
    // data URL 走浏览器原生 fetch（不走网络，浏览器内部直接解析，最可靠）
    if (url.startsWith('data:')) {
      const res = await fetch(url);
      return await res.blob();
    }
    // 远程 URL 通过代理转 dataUrl，再走原生 fetch
    const dataUrl = await convertRemoteImageToDataUrl(url);
    const res = await fetch(dataUrl);
    return await res.blob();
  }

  async function batchDownloadSelected() {
    const items = boardItems.filter(
      (item) =>
        selectedBoardIds.has(item.id) &&
        item.status !== 'pending' &&
        item.status !== 'error' &&
        (item.annotatedUrl || item.url)
    );

    if (items.length === 0) {
      setStatus('请先勾选画板中要下载的图片。');
      return;
    }

    if (items.length === 1) {
      downloadImage(items[0]);
      setStatus('已开始下载所选图片。');
      return;
    }

    try {
      setStatus(`正在打包 ${items.length} 张图为 zip...`);
      // JSZip 按需动态导入，避免阻塞首屏加载
      const { default: JSZip } = await import('jszip');
      const zip = new JSZip();

      for (let i = 0; i < items.length; i++) {
        const item = items[i];
        const sourceUrl = item.annotatedUrl || item.url;
        setStatus(`正在下载第 ${i + 1}/${items.length} 张...`);
        try {
          const blob = await fetchAsBlob(sourceUrl);
          const ext = blob.type.includes('jpeg') ? 'jpg' : blob.type.includes('webp') ? 'webp' : 'png';
          const safeName = (item.title || `sanhe-image-${i + 1}`).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
          zip.file(`${String(i + 1).padStart(2, '0')}_${safeName}.${ext}`, blob);
        } catch (err: any) {
          setStatus(`第 ${i + 1} 张打包失败：${err?.message || String(err)}，继续打包剩余图片...`);
        }
      }

      const zipBlob = await zip.generateAsync(
        { type: 'blob' },
        (metadata) => {
          const pct = Math.round(metadata.percent);
          if (pct % 20 === 0 || pct === 100) {
            setStatus(`正在打包压缩… ${pct}%`);
          }
        }
      );
      const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      const url = URL.createObjectURL(zipBlob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sanhe-images-${ts}.zip`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 60000);

      setStatus(`已下载：sanhe-images-${ts}.zip（${items.length} 张）`);
    } catch (err: any) {
      setStatus(`批量下载失败：${err?.message || String(err)}`);
    }
  }

  async function convertRemoteImageToDataUrl(url: string) {
    const res = await fetch('/api/image-to-base64', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ url }),
    });

    const json = await res.json().catch(() => null);

    if (!res.ok || !json?.dataUrl) {
      throw new Error(json?.error || `图片转码失败，HTTP ${res.status}`);
    }

    return String(json.dataUrl);
  }

  async function ensureBoardItemDataUrl(item: BoardItem) {
    const source = item.annotatedUrl || item.url;

    if (!source || source.startsWith('data:')) return item;

    setStatus('正在准备可标注图片...');

    const dataUrl = await convertRemoteImageToDataUrl(source);
    const nextItem = item.annotatedUrl ? { ...item, annotatedUrl: dataUrl } : { ...item, url: dataUrl };

    setBoardItems((items) => items.map((old) => (old.id === item.id ? nextItem : old)));
    return nextItem;
  }

  async function openAnnotation(item: BoardItem) {
    try {
      const nextItem = await ensureBoardItemDataUrl(item);

      setAnnotation({
        item: nextItem,
        tool: 'pen',
        text: '修改这里',
        color: '#ff3b30',
        lineWidth: 5,
      });

      setStatus('图片已准备好，可以标注。');
    } catch (err: any) {
      setStatus(`图片准备失败：${err?.message || String(err)}。请确认服务器已新增 /api/image-to-base64 接口并已重新 build。`);
    }
  }

  async function editBoardItem(item: BoardItem) {
    let targetItem = item;

    try {
      targetItem = await ensureBoardItemDataUrl(item);
    } catch {
      targetItem = item;
    }

    const useUrl = targetItem.annotatedUrl || targetItem.url;

    setTab('edit');
    setGlobalPrompt(targetItem.note || targetItem.title || '');

    if (useUrl.startsWith('data:')) {
      setEditTargetImages([
        {
          name: targetItem.annotatedUrl ? '已标注图片.png' : '待修改图片.png',
          base64: useUrl,
        },
      ]);
      setEditGuideImages([]);

      setEditPrompt(
        targetItem.annotatedUrl
          ? '请重点修改标注图中红色圈出、箭头指向、矩形框选或文字说明的位置。未标注区域尽量保持不变。参考图如有上传，请只参考指定位置的颜色、形状、材质或结构，不要改动整个产品主体。'
          : '请基于这张图进行局部修改，保持产品主体不变，仅按我的新要求调整画面。'
      );

      setStatus('已带入局部修改模式。你可以继续上传参考图，并在修改说明里写清楚圈选位置要怎么改。');
      return;
    }

    setEditTargetImages([]);
    setEditGuideImages([]);
    setEditPrompt(
      '请基于画板中的这张图进行局部修改。该图片是远程链接，系统未能转成可编辑图片，请先下载后重新上传。'
    );
    setStatus('已切换到局部修改，但远程图片未能转成可编辑图片。');
  }

  // 当前选中供应商的可用模型；图生图/批量/局部/跨境都用它，识图(reverse)仍用视觉模型。
  const activeProviderOption = providers.find((p) => p.id === provider) || providers[0];
  const activeImageModels = (activeProviderOption?.models?.length ? activeProviderOption.models : imageModels);
  const currentModels = tab === 'reverse' ? visionModels : activeImageModels;
  const selectedCrossBorderTemplate = getSelectedCrossBorderTemplate();

  // 把 keySource 翻译成员工能看懂的中文来源说明
  const keySourceLabel =
    modelInfo.keySource === 'user'
      ? '你的个人 Key'
      : modelInfo.keySource === 'group'
      ? `接口分组「${modelInfo.apiGroupName || '默认分组'}」`
      : '系统默认配置 (.env)';

  return (
    <div className="page">
      <Header title="AI 做图工作台" role={profile?.role} />
      <style>{globalTechCss}</style>

      <main
        className="sanhe-workspace-grid"
        style={{
          padding: 18,
          display: 'grid',
          gridTemplateColumns: '460px 1fr',
          gap: 18,
          height: 'calc(100vh - 64px)',
          boxSizing: 'border-box',
        }}
      >
        <section
          className="sanhe-workspace-side"
          style={{
            display: 'grid',
            gridTemplateColumns: '94px 1fr',
            gap: 14,
            minHeight: 0,
            minWidth: 0,
          }}
        >
          <aside className="sanhe-mode-rail" style={railStyles.wrap}>
            <ModeButton active={tab === 'image'} emoji="🎨" title="图生图" sub="IMG" onClick={() => handleTabChange('image')} />
            <ModeButton active={tab === 'batch'} emoji="⚡" title="批量定向" sub="BATCH" onClick={() => handleTabChange('batch')} />
            <ModeButton active={tab === 'edit'} emoji="✂️" title="局部修改" sub="EDIT" onClick={() => handleTabChange('edit')} />
            <ModeButton active={tab === 'reverse'} emoji="🔮" title="反推指令" sub="PROMPT" onClick={() => handleTabChange('reverse')} />
            <ModeButton active={tab === 'crossBorder'} emoji="🛒" title="模仿套图" sub="CROSS" onClick={() => handleTabChange('crossBorder')} />
            <ModeButton active={tab === 'history'} emoji="📚" title="历史记录" sub="HISTORY" onClick={() => handleTabChange('history')} />
          </aside>

          <aside
            className="card"
            style={{
              padding: 18,
              height: '100%',
              overflowY: 'auto',
              overflowX: 'hidden',
              minWidth: 0,
            }}
          >
            <div style={panelStyles.panelHeader}>
              <div>
                <div style={panelStyles.panelTitle}>
                  {tab === 'image' && '图生图模式'}
                  {tab === 'batch' && '批量定向模式'}
                  {tab === 'edit' && '局部修改模式'}
                  {tab === 'reverse' && '反推指令模式'}
                  {tab === 'crossBorder' && '跨境图片专区'}
                  {tab === 'history' && '历史记录'}
                </div>
                <div style={panelStyles.panelDesc}>
                  {tab === 'image' && '上传参考图，按你的要求直接生成图片'}
                  {tab === 'batch' && '为不同图位设置独立要求，批量输出'}
                  {tab === 'edit' && '圈选标注 + 上传参考图，精准说明哪里需要修改'}
                  {tab === 'reverse' && '上传竞品图，自动输出可复制的生图提示词'}
                  {tab === 'crossBorder' && '上传产品图，按后台模板生成跨境生图指令并一键出图'}
                  {tab === 'history' && '查看反推提示词历史和生图历史，一键复用'}
                </div>
              </div>
            </div>

            {tab !== 'history' ? (
              <>
                {/* 出图接口选择：openai(官方/中转) 与 gemini 自由切换；仅当 .env 配齐 gemini 时才出现两项 */}
                {providers.length > 1 && tab !== 'reverse' ? (
                  <div style={{ marginBottom: 12, padding: '10px 12px', borderRadius: 'var(--radius-md)', background: 'var(--panel-glass)', border: '1px solid var(--line)' }}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-hi)', marginBottom: 8 }}>出图接口（可自由切换）</div>
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                      {providers.map((p) => {
                        const activeSel = p.id === provider;
                        return (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              const pid = (p.id === 'gemini' ? 'gemini' : 'openai') as 'openai' | 'gemini';
                              setProvider(pid);
                              const def = p.defaultModel || p.models[0];
                              if (def) { setModel(def); setCrossBorderImageModel(def); }
                            }}
                            style={{
                              padding: '6px 12px', borderRadius: 999, cursor: 'pointer', fontSize: 12, fontWeight: 600,
                              border: activeSel ? '1px solid var(--line-hot)' : '1px solid var(--line)',
                              background: activeSel ? 'var(--accent-soft)' : 'color-mix(in srgb, var(--bg-1) 72%, var(--clear))',
                              color: activeSel ? 'var(--accent-hi)' : 'var(--text-mid)',
                              boxShadow: activeSel ? '0 0 22px var(--accent-glow)' : 'none',
                              transition: 'border-color var(--motion-base), box-shadow var(--motion-base), transform var(--motion-fast)',
                            }}
                          >
                            {p.label}
                          </button>
                        );
                      })}
                    </div>
                    <div style={{ marginTop: 6, fontSize: 11, color: 'var(--text-lo)' }}>
                      当前：<strong style={{ color: 'var(--accent-hi)' }}>{activeProviderOption?.label || 'OpenAI / 中转'}</strong>
                    </div>
                  </div>
                ) : null}

                {/* 顶部「模型选择」对跨境专区无意义（跨境用下方的识图模型+出图模型），故在跨境 Tab 下隐藏 */}
                {tab !== 'crossBorder' ? (
                <div style={panelStyles.modelBox}>
                  <div style={panelStyles.modelTopRow}>
                    <div>
                      <div style={panelStyles.modelTitle}>模型选择</div>
                      <div style={panelStyles.modelDesc}>读取当前 API 接口可用模型</div>
                    </div>

                    <button type="button" className="btn ghost small" onClick={loadModels}>
                      <RefreshCw size={16}/> 刷新模型
                    </button>
                  </div>

                  <select style={panelStyles.modelSelect} value={model} onChange={(e) => setModel(e.target.value)}>
                    {currentModels.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>

                  {/* 当前账号对接信息：让员工一眼看清用的是哪个 Key / 哪个模型 */}
                  <div
                    style={{
                      marginTop: 10,
                      padding: '8px 10px',
                      borderRadius: 10,
                      background: 'var(--panel-glass)',
                      border: '1px solid var(--line)',
                      color: 'var(--text-mid)',
                      fontSize: 12,
                      lineHeight: 1.6,
                    }}
                  >
                    当前对接：<strong style={{ color: 'var(--accent-hi)' }}>{model}</strong>
                    {' ｜ '}来源：<strong style={{ color: 'var(--accent-hi)' }}>{keySourceLabel}</strong>
                  </div>
                </div>
                ) : null}

                {tab !== 'crossBorder' ? (
                  <>
                    {/* 主提示词只在「图生图」保留：批量定向每个图位有自己指令、局部修改有局部要求，全局主提示词没用了 */}
                    {tab === 'image' ? (
                      <>
                        <div style={{ height: 14 }} />
                        <label className="label">主提示词 / 全局要求</label>
                        <DebouncedTextarea
                          value={globalPrompt}
                          onChange={setGlobalPrompt}
                          placeholder="这里写所有图片通用要求"
                        />
                      </>
                    ) : null}

                    <div style={{ height: 14 }} />

                    <label className="label">禁止出现 / 负向提示词（强烈建议填写，避免跑偏）</label>
                    <DebouncedTextarea
                      value={negativePrompt}
                      onChange={setNegativePrompt}
                      placeholder="例如：禁止出现人脸、模特、品牌 Logo、文字水印、动漫风、卡通风、与产品无关的物体"
                      style={{ minHeight: 80 }}
                    />
                  </>
                ) : null}
              </>
            ) : null}

            {tab === 'history' && (
              <HistoryPanel
                loading={historyLoading}
                promptHistory={promptHistory}
                imageHistory={imageHistory}
                planHistory={crossBorderPlanHistory}
                onRefresh={loadHistory}
                onUsePrompt={usePromptHistory}
                onPutImages={putHistoryImagesToBoard}
                onViewPlan={viewCrossBorderPlanHistory}
              />
            )}

            {tab === 'image' && (
              <ImageToImageTab
                commonRefs={commonRefs}
                setCommonRefs={setCommonRefs}
                removeCommonRef={removeCommonRef}
                clearCommonRefs={clearCommonRefs}
                imageCount={imageCount}
                setImageCount={setImageCount}
                imageRatio={imageRatio}
                setImageRatio={setImageRatio}
                imageSize={imageSize}
                setImageSize={setImageSize}
                addFiles={addFiles}
                onGenerate={() => generate('image_to_image')}
              />
            )}

            {tab === 'batch' && (
              <BatchTab
                batchSlots={batchSlots}
                setBatchSlots={setBatchSlots}
                selectedBatchIndexes={selectedBatchIndexes}
                toggleBatchSelection={toggleBatchSelection}
                selectAllBatch={selectAllBatch}
                clearBatchSelection={clearBatchSelection}
                generateSelectedBatch={generateSelectedBatch}
                fileToBase64={fileToBase64}
              />
            )}

            {tab === 'edit' && (
              <EditTab
                editTargetImages={editTargetImages}
                setEditTargetImages={setEditTargetImages}
                removeEditTarget={removeEditTarget}
                clearEditTargets={clearEditTargets}
                editGuideImages={editGuideImages}
                setEditGuideImages={setEditGuideImages}
                removeEditGuide={removeEditGuide}
                clearEditGuides={clearEditGuides}
                editPrompt={editPrompt}
                setEditPrompt={setEditPrompt}
                imageCount={imageCount}
                setImageCount={setImageCount}
                addFiles={addFiles}
                onGenerate={() => generate('edit')}
              />
            )}

            {tab === 'reverse' && (
              <ReverseTab
                reverseImage={reverseImage}
                setReverseImage={setReverseImage}
                clearReverseImage={clearReverseImage}
                reverseTemplate={reverseTemplate}
                setReverseTemplate={setReverseTemplate}
                reverseOutput={reverseOutput}
                setReverseOutput={setReverseOutput}
                onReversePrompt={reversePrompt}
                onUseAsMainPrompt={() => {
                  setGlobalPrompt(reverseOutput);
                  handleTabChange('image');
                }}
                fileToBase64={fileToBase64}
              />
            )}

            {tab === 'crossBorder' && (
              <CrossBorderTab
                crossBorderTemplates={crossBorderTemplates}
                crossBorderTemplateId={crossBorderTemplateId}
                applyCrossBorderTemplate={applyCrossBorderTemplate}
                selectedCrossBorderTemplate={selectedCrossBorderTemplate}
                crossBorderMainRefs={crossBorderMainRefs}
                setCrossBorderMainRefs={setCrossBorderMainRefs}
                removeCrossBorderMainRef={removeCrossBorderMainRef}
                clearCrossBorderMainRefs={clearCrossBorderMainRefs}
                crossBorderAssistRefs={crossBorderAssistRefs}
                setCrossBorderAssistRefs={setCrossBorderAssistRefs}
                removeCrossBorderAssistRef={removeCrossBorderAssistRef}
                clearCrossBorderAssistRefs={clearCrossBorderAssistRefs}
                crossBorderMockRefs={crossBorderMockRefs}
                setCrossBorderMockRefs={setCrossBorderMockRefs}
                removeCrossBorderMockRef={removeCrossBorderMockRef}
                clearCrossBorderMockRefs={clearCrossBorderMockRefs}
                crossBorderProductInfo={crossBorderProductInfo}
                setCrossBorderProductInfo={setCrossBorderProductInfo}
                crossBorderExtra={crossBorderExtra}
                setCrossBorderExtra={setCrossBorderExtra}
                crossBorderNegativePrompt={crossBorderNegativePrompt}
                setCrossBorderNegativePrompt={setCrossBorderNegativePrompt}
                crossBorderPromptModel={crossBorderPromptModel}
                setCrossBorderPromptModel={setCrossBorderPromptModel}
                visionModels={visionModels}
                imageModels={activeImageModels}
                crossBorderImageModel={crossBorderImageModel}
                setCrossBorderImageModel={setCrossBorderImageModel}
                onRefreshModels={loadModels}
                visionKeySourceLabel={keySourceLabel}
                crossBorderImageRatio={crossBorderImageRatio}
                setCrossBorderImageRatio={setCrossBorderImageRatio}
                crossBorderImageSize={crossBorderImageSize}
                setCrossBorderImageSize={setCrossBorderImageSize}
                crossBorderPlanCount={crossBorderPlanCount}
                setCrossBorderPlanCount={setCrossBorderPlanCount}
                crossBorderImageCount={crossBorderImageCount}
                setCrossBorderImageCount={setCrossBorderImageCount}
                crossBorderDesignRunning={crossBorderDesignRunning}
                onStartDesign={startCrossBorderDesign}
                crossBorderPlansCount={crossBorderPlans.length}
                onOpenPlanModal={() => setCrossBorderPlanModalOpen(true)}
                addFiles={addFiles}
              />
            )}
          </aside>
        </section>

        <section style={canvasStyles.shell}>
          <CanvasToolbar
            status={status}
            zoom={zoom}
            onZoomIn={() => setZoom((value) => Math.min(2.5, Number((value + 0.1).toFixed(2))))}
            onZoomOut={() => setZoom((value) => Math.max(0.4, Number((value - 0.1).toFixed(2))))}
            onReset={() => setZoom(1)}
            onImport={() => importInputRef.current?.click()}
            onSave={saveBoard}
            onClear={clearBoard}
            count={boardItems.length}
            selectedCount={selectedBoardIds.size}
            failedRetryableCount={failedRetryableCount}
            retryingFailedImages={retryingFailedImages}
            onSelectAll={selectAllBoardImages}
            onClearSelection={clearBoardSelection}
            onBatchDownload={batchDownloadSelected}
            onRetryFailed={retryFailedBoardItems}
          />

          <input ref={importInputRef} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={importImagesToBoard} />

          <div style={canvasStyles.viewport}>
            <div
              style={{
                ...canvasStyles.inner,
                transform: `scale(${zoom})`,
              }}
            >
              {boardItems.length === 0 ? (
                <div style={canvasStyles.empty}>
                  <h3 style={{ margin: '0 0 8px' }}>画布 / 生成结果</h3>
                  <p style={{ margin: 0 }}>
                    生成图片后会自动出现在这里。点击图片卡片的“标注”，可以画圈、画箭头、写文字，再进入局部修改。
                  </p>
                </div>
              ) : null}

              {boardItems.map((item, index) => (
                <div
                  key={item.id}
                  className="sanhe-board-card sanhe-image-reveal"
                  style={{
                    ...canvasStyles.card,
                    left: item.x,
                    top: item.y,
                    width: item.width,
                    cursor: dragging?.id === item.id ? 'grabbing' : 'grab',
                    animationDelay: `${Math.min(index, 12) * 60}ms`,
                    border:
                      item.status === 'error'
                        ? '1px solid color-mix(in srgb, var(--status-danger) 54%, var(--line))'
                        : item.status === 'pending'
                        ? '1px solid var(--line-hot)'
                        : selectedBoardIds.has(item.id)
                        ? '1px solid var(--accent)'
                        : '1px solid var(--line-strong)',
                    boxShadow: selectedBoardIds.has(item.id)
                      ? '0 0 0 2px var(--accent-soft), 0 12px 40px var(--shade-2)'
                      : undefined,
                  }}
                  onMouseDown={(event) => startDrag(event, item)}
                >
                  <div style={canvasStyles.cardHeader}>
                    <div style={canvasStyles.cardHeaderTop}>
                      {item.status !== 'pending' && item.status !== 'error' && (item.annotatedUrl || item.url) ? (
                        <input
                          type="checkbox"
                          checked={selectedBoardIds.has(item.id)}
                          onChange={() => toggleBoardSelection(item.id)}
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            flexShrink: 0,
                            accentColor: 'var(--accent)',
                            cursor: 'pointer',
                          }}
                          title="选中用于批量下载"
                        />
                      ) : null}
                      <div style={canvasStyles.cardMeta}>
                        <div style={canvasStyles.cardTitle}>
                          <span style={{ whiteSpace: 'nowrap' }}>
                            {item.status === 'pending' ? '运行中' : item.status === 'error' ? '生成失败' : item.type === 'imported' ? '导入图片' : '生成图片'}
                          </span>
                          {item.annotatedUrl ? <span style={canvasStyles.markBadge}>已标注</span> : null}
                        </div>
                      </div>
                    </div>

                    {item.status !== 'pending' ? (
                      <div className="sanhe-card-actions" style={canvasStyles.cardActions}>
                        <button
                          className="btn ghost icon-row"
                          title="放大查看"
                          onMouseDown={(e) => e.stopPropagation()}
                          onClick={() => {
                            const list = boardItems.filter(
                              (it) => it.status !== 'pending' && it.status !== 'error' && (it.annotatedUrl || it.url)
                            );
                            const idx = list.findIndex((it) => it.id === item.id);
                            setViewerIndex(idx >= 0 ? idx : 0);
                          }}
                        >
                          <ZoomIn size={16}/><span style={canvasStyles.iconLabel}>放大</span>
                        </button>
                        <button className="btn info icon-row" onClick={() => openAnnotation(item)} title="标注">
                          <PenLine size={16}/><span style={canvasStyles.iconLabel}>标注</span>
                        </button>
                        <button className="btn ghost icon-row" onClick={() => editBoardItem(item)} title="修改">
                          <Pencil size={16}/><span style={canvasStyles.iconLabel}>修改</span>
                        </button>
                        {item.regenParams ? (
                          <button className="btn ghost icon-row" onClick={() => regenerateBoardItem(item)} title="用相同参数重新生成一张">
                            <RefreshCw size={16}/><span style={canvasStyles.iconLabel}>重新生成</span>
                          </button>
                        ) : null}
                        <button className="btn ghost icon-row" onClick={() => downloadImage(item)} title="下载">
                          <Download size={16}/><span style={canvasStyles.iconLabel}>下载</span>
                        </button>
                        <button className="btn danger icon-row" onClick={() => deleteBoardItem(item.id)} title="删除">
                          <Trash2 size={16}/>
                        </button>
                      </div>
                    ) : null}
                  </div>

                  <div style={canvasStyles.imageWrap}>
                    {item.status === 'pending' ? (
                      <div style={canvasStyles.pendingBox}>
                        <div style={canvasStyles.pendingShimmer} />
                        <div style={canvasStyles.pendingDot} />
                        <div style={{ ...canvasStyles.pendingTitle, position: 'relative', zIndex: 1 }}>{item.title}</div>
                        <div style={{ ...canvasStyles.pendingDesc, position: 'relative', zIndex: 1 }}>正在生成，请稍候...</div>
                      </div>
                    ) : item.status === 'error' ? (
                      <div style={canvasStyles.errorBox}>
                        <div style={canvasStyles.errorTitle}>生成失败</div>
                        <div style={canvasStyles.errorText}>{item.errorText || item.note || '接口返回异常'}</div>
                      </div>
                    ) : (
                      <img src={item.annotatedUrl || item.url} alt={item.title} style={canvasStyles.boardImage} />
                    )}
                  </div>

                  <div style={canvasStyles.cardText}>
                    <div style={canvasStyles.cardTextHead}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', minWidth: 0 }}>
                        <strong>{item.type === 'imported' ? '导入图片' : '生成图片'}</strong>
                        {item.type === 'generated' && item.model ? (
                          <span
                            title={`生成模型：${item.model}`}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              maxWidth: '100%',
                              padding: '2px 8px',
                              borderRadius: 999,
                              background: 'var(--accent-soft)',
                              border: '1px solid var(--line-hot)',
                              color: 'var(--accent-hi)',
                              fontSize: 11,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            <Brain size={14}/> {item.model}
                          </span>
                        ) : null}
                      </span>
                      {item.note && item.status !== 'pending' ? (
                        <button
                          className="btn ghost small"
                          title="复制完整指令"
                          onClick={() => {
                            try {
                              navigator.clipboard?.writeText(item.note || '');
                              setStatus('已复制该图的生成指令');
                            } catch {
                              // 忽略
                            }
                          }}
                        >
                          <Copy size={16}/> 复制指令
                        </button>
                      ) : null}
                    </div>
                    <p style={canvasStyles.cardNote}>{item.note || item.title}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      </main>

      {/* 画布图片查看器：点卡片「放大」打开，可上一张/下一张/关闭 */}
      {viewerIndex !== null
        ? (() => {
            const list = boardItems.filter(
              (it) => it.status !== 'pending' && it.status !== 'error' && (it.annotatedUrl || it.url)
            );
            const current = list[viewerIndex];
            if (!current) return null;
            const go = (delta: number) => {
              const next = viewerIndex + delta;
              if (next >= 0 && next < list.length) setViewerIndex(next);
            };
            return (
              <div style={canvasStyles.viewerBackdrop} onClick={() => setViewerIndex(null)}>
                <button
                  style={{ ...canvasStyles.viewerClose }}
                  onClick={(e) => {
                    e.stopPropagation();
                    setViewerIndex(null);
                  }}
                  title="关闭"
                >
                  ✕
                </button>
                {viewerIndex > 0 ? (
                  <button
                    style={{ ...canvasStyles.viewerNav, left: 18 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      go(-1);
                    }}
                    title="上一张"
                  >
                    ‹
                  </button>
                ) : null}
                <img
                  src={current.annotatedUrl || current.url}
                  alt={current.title}
                  style={canvasStyles.viewerImg}
                  onClick={(e) => e.stopPropagation()}
                />
                {viewerIndex < list.length - 1 ? (
                  <button
                    style={{ ...canvasStyles.viewerNav, right: 18 }}
                    onClick={(e) => {
                      e.stopPropagation();
                      go(1);
                    }}
                    title="下一张"
                  >
                    ›
                  </button>
                ) : null}
                <div style={canvasStyles.viewerCounter}>
                  {viewerIndex + 1} / {list.length}
                </div>
              </div>
            );
          })()
        : null}

      {/* 跨境方案弹窗：放在组件树顶层（main 外），避免被左侧面板的 overflow 裁切 */}
      {crossBorderPlanModalOpen ? (
        <CrossBorderPlanModal
          plans={crossBorderPlans}
          mainRefs={crossBorderMainRefs}
          runningMessage={crossBorderRunningMessage}
          showResults={planModalShowResults}
          onClose={() => {
            setCrossBorderPlanModalOpen(false);
            setPlanModalShowResults(false);
          }}
          onPatchPlan={(id, patch) =>
            setCrossBorderPlans((items) =>
              items.map((item) => (item.id === id ? { ...item, ...patch } : item))
            )
          }
          onRunPlan={runCrossBorderPlan}
          onRunAll={runAllCrossBorderPlans}
        />
      ) : null}

      {annotation ? (
        <AnnotationModal
          annotation={annotation}
          token={token}
          onClose={() => setAnnotation(null)}
          onChange={setAnnotation}
          onSaved={(dataUrl) => {
            setBoardItems((items) =>
              items.map((item) => (item.id === annotation.item.id ? { ...item, annotatedUrl: dataUrl } : item))
            );
            setAnnotation(null);
            setStatus('标注已保存。点击该图片“修改”，会自动带入标注图用于局部修改。');
          }}
          onUseForEdit={(dataUrl, refs, note) => {
            setBoardItems((items) =>
              items.map((item) => (item.id === annotation.item.id ? { ...item, annotatedUrl: dataUrl } : item))
            );
            setAnnotation(null);
            applyAnnotationDirectToEdit({ name: '标注后的待修改图.png', base64: dataUrl }, refs, note);
          }}
        />
      ) : null}
    </div>
  );
}
