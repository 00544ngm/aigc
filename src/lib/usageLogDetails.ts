export type UsagePromptEntry = {
  label?: string;
  prompt: string;
};

export type UsageLogFilters = {
  days: number;
  username: string;
  action: string;
  onlyFailed: boolean;
  startIso: string;
  endIso: string;
};

function cleanText(value: unknown) {
  return String(value || '').replace(/\r\n/g, '\n').trim();
}

function clampText(value: string, maxLength = 12000) {
  return value.length > maxLength ? `${value.slice(0, maxLength)}\n...（已截断）` : value;
}

export function buildUsageLogPrompt(input: {
  module: string;
  rawPrompt?: string;
  negativePrompt?: string;
  sentPrompts?: UsagePromptEntry[];
  templateName?: string | null;
}) {
  const module = cleanText(input.module) || 'unknown';
  const rawPrompt = cleanText(input.rawPrompt);
  const negativePrompt = cleanText(input.negativePrompt);
  const templateName = cleanText(input.templateName);
  const sentPrompts = (input.sentPrompts || [])
    .map((item) => ({
      label: cleanText(item.label),
      prompt: cleanText(item.prompt),
    }))
    .filter((item) => item.prompt);

  const blocks: string[] = [`模块：${module}`];

  if (templateName) blocks.push(`模板：${templateName}`);
  if (rawPrompt) blocks.push(`用户提示词：\n${rawPrompt}`);
  if (negativePrompt) blocks.push(`负向提示词：\n${negativePrompt}`);

  if (sentPrompts.length === 1) {
    blocks.push(`实际发送给上游：\n${sentPrompts[0].prompt}`);
  } else if (sentPrompts.length > 1) {
    blocks.push(
      [
        '实际发送给上游：',
        ...sentPrompts.map((item, index) => {
          const title = item.label || `任务 ${index + 1}`;
          return `${index + 1}. ${title}\n${item.prompt}`;
        }),
      ].join('\n\n')
    );
  }

  const text = blocks.filter(Boolean).join('\n\n').trim();
  return text ? clampText(text) : null;
}

function parseDateStart(value: string) {
  const text = cleanText(value);
  if (!text) return '';
  const date = new Date(`${text.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

function parseDateEnd(value: string) {
  const text = cleanText(value);
  if (!text) return '';
  const date = new Date(`${text.slice(0, 10)}T23:59:59.999Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

export function parseUsageLogQuery(params: URLSearchParams): UsageLogFilters {
  const daysParam = Number(params.get('days') || '');
  const days = Number.isFinite(daysParam) && daysParam > 0 ? Math.min(90, Math.round(daysParam)) : 30;
  const startIso =
    parseDateStart(params.get('startDate') || params.get('from') || '') ||
    new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const endIso = parseDateEnd(params.get('endDate') || params.get('to') || '');
  const onlyFailed = ['1', 'true', 'yes'].includes(cleanText(params.get('onlyFailed')).toLowerCase());

  return {
    days,
    username: cleanText(params.get('username')),
    action: cleanText(params.get('action')),
    onlyFailed,
    startIso,
    endIso,
  };
}

export function usageLogHasFailures(log: { metadata?: any }) {
  const errors = log.metadata?.errors;
  return Array.isArray(errors) && errors.length > 0;
}
