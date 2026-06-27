/**
 * workspace 模块共享类型定义
 *
 * 这里集中了原 src/app/workspace/page.tsx 顶部的所有 type，方便后续按模块拆分时统一引用。
 * 拆分时只做了搬运，没有改变任何字段。
 */

export type Result = {
  url: string;
  label?: string;
  revised_prompt?: string;
  failed?: boolean;
  error?: string;
};

export type RefImage = {
  name: string;
  base64: string;
};

export type BatchSlot = {
  name: string;
  prompt: string;
  fileName: string;
  base64: string;
};

export type CrossBorderTemplate = {
  id: string;
  name: string;
  status: 'active' | 'disabled';
  prompt_template: string;
  negative_prompt: string;
  default_image_count: number;
  default_image_ratio: string;
  default_image_size: string;
  sort_order: number;
};

export type CrossBorderPlan = {
  id: string;
  name: string;
  referenceName: string;
  referenceImage: string;
  description: string;
  prompt: string;
  promptDraft: string;
  ratio: string;
  size: string;
  status: 'draft' | 'running' | 'done' | 'error';
  resultImages: Result[];
  errorText?: string;
  // 用户为该方案额外「指定的竞品参考图」（base64），选填；填了出图时会作为额外参考
  customReference?: string;
  customReferenceName?: string;
};

// 历史方案：一次「开始设计」生成的一批方案（用于历史记录回看）
export type CrossBorderPlanHistory = {
  id: string;
  createdAt: number;
  plans: CrossBorderPlan[];
};

export type RegenParams = {
  module: 'image_to_image' | 'batch' | 'edit' | 'cross_border';
  model: string;
  // 出图供应商：openai（官方/中转）或 gemini（Google）。选填，老数据缺省按 openai。
  provider?: 'openai' | 'gemini';
  prompt: string;
  negativePrompt?: string;
  imageRatio?: string;
  imageSize?: string;
  references?: string[];
  editGuides?: string[];
  requestBody?: any;
};

export type BoardItem = {
  id: string;
  url: string;
  annotatedUrl?: string;
  title: string;
  note?: string;
  x: number;
  y: number;
  width: number;
  type: 'generated' | 'imported';
  status?: 'pending' | 'done' | 'error';
  errorText?: string;
  // 实际生成这张图所用的「出图模型」名称（仅 generated 类型会带，用于在画板上标明是哪个模型出的图）
  model?: string;
  // 重新生成所需的参数（仅 generated 类型的图会带）
  regenParams?: RegenParams;
};

export type DragState = {
  id: string;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
};

export type TabKey = 'image' | 'batch' | 'edit' | 'reverse' | 'crossBorder' | 'history';

export type AnnotateTool = 'pen' | 'circle' | 'rect' | 'arrow' | 'text';

export type AnnotationState = {
  item: BoardItem;
  tool: AnnotateTool;
  text: string;
  color: string;
  lineWidth: number;
};

export type HistoryItem = {
  id: string;
  created_at: string;
  username: string | null;
  action: string;
  model: string;
  image_count: number;
  metadata?: any;
};

export type ApiConfig = {
  baseUrl: string;
  apiKey: string;
  defaultModel: string;
  models: string;
  size?: string;
  note?: string;
};

export type ApiSettings = {
  image: ApiConfig;
  vision: ApiConfig;
};
