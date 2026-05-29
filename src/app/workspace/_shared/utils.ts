/**
 * workspace 模块共享工具函数
 *
 * - defaultApiSettings: 默认的 API 设置
 * - getHistoryText: 取历史记录的展示文本
 * - actionName: 把后端的 action 字段翻译成中文
 * - formatTime: 把 created_at 时间戳格式化成「月/日 时:分」
 */

import type { ApiSettings, HistoryItem } from './types';

export function defaultApiSettings(): ApiSettings {
  return {
    image: {
      baseUrl: '',
      apiKey: '',
      defaultModel: 'gpt-image-2-all',
      models: 'gpt-image-2-all',
      size: '1024x1024',
      note: '图片生成模型：用于图生图、批量定向、局部修改',
    },
    vision: {
      baseUrl: '',
      apiKey: '',
      defaultModel: 'gemini-3.1-pro-preview',
      models: 'gemini-3.1-pro-preview',
      size: '',
      note: '文字/识图模型：用于反推提示词、图片分析',
    },
  };
}

export function getHistoryText(item: HistoryItem) {
  return String(item?.metadata?.summary || item?.metadata?.note || item?.metadata?.keySource || '').slice(0, 180);
}

export function actionName(action: string) {
  const map: Record<string, string> = {
    image_to_image: '图生图',
    batch: '批量',
    edit: '局部修改',
    reverse_prompt: '反推',
  };
  return map[action] || action;
}

export function formatTime(value: string) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
