/**
 * API 设置面板（含子组件 ApiConfigCard）
 *
 * 注意：原 page.tsx 里这个组件并未被实际挂载到任何 tab，但代码留着以备后续使用。拆分时同样保留。
 */

import type { ApiConfig, ApiSettings } from '../_shared/types';
import { settingsStyles } from '../_shared/styles';

function ApiConfigCard({
  title,
  desc,
  typeLabel,
  config,
  disabled,
  onChange,
}: {
  title: string;
  desc: string;
  typeLabel: string;
  config: ApiConfig;
  disabled: boolean;
  onChange: (value: Partial<ApiConfig>) => void;
}) {
  return (
    <div style={settingsStyles.card}>
      <div style={settingsStyles.cardHead}>
        <div>
          <div style={settingsStyles.cardTitle}>{title}</div>
          <div style={settingsStyles.cardDesc}>{desc}</div>
        </div>
        <span style={settingsStyles.badge}>{typeLabel}</span>
      </div>

      <label className="label">接口地址 Base URL</label>
      <input
        className="input"
        disabled={disabled}
        value={config.baseUrl}
        onChange={(e) => onChange({ baseUrl: e.target.value })}
        placeholder="例如：https://yunwu.ai/v1"
      />

      <label className="label">API Key</label>
      <input
        className="input"
        disabled={disabled}
        value={config.apiKey}
        onChange={(e) => onChange({ apiKey: e.target.value })}
        placeholder="sk-..."
      />

      <label className="label">默认模型</label>
      <input
        className="input"
        disabled={disabled}
        value={config.defaultModel}
        onChange={(e) => onChange({ defaultModel: e.target.value })}
        placeholder="例如：gpt-image-2-all"
      />

      <label className="label">可选模型，多个用英文逗号隔开</label>
      <textarea
        className="textarea"
        disabled={disabled}
        style={{ minHeight: 74 }}
        value={config.models}
        onChange={(e) => onChange({ models: e.target.value })}
        placeholder="model-a,model-b,model-c"
      />

      <label className="label">尺寸 / 备注</label>
      <input
        className="input"
        disabled={disabled}
        value={config.size || ''}
        onChange={(e) => onChange({ size: e.target.value })}
        placeholder="图片模型填 1024x1024，文字模型可空"
      />

      <textarea
        className="textarea"
        disabled={disabled}
        style={{ minHeight: 80 }}
        value={config.note || ''}
        onChange={(e) => onChange({ note: e.target.value })}
        placeholder="备注：这个 Key 对应什么模型、什么用途、是否收费高等"
      />
    </div>
  );
}

export function ApiSettingsPanel({
  settings,
  saving,
  isAdmin,
  onChange,
  onSave,
  onRefreshModels,
}: {
  settings: ApiSettings;
  saving: boolean;
  isAdmin: boolean;
  onChange: (value: ApiSettings) => void;
  onSave: () => void;
  onRefreshModels: () => void;
}) {
  function patch(type: keyof ApiSettings, patchValue: Partial<ApiConfig>) {
    onChange({
      ...settings,
      [type]: {
        ...settings[type],
        ...patchValue,
      },
    });
  }

  return (
    <section style={settingsStyles.wrap}>
      {!isAdmin ? (
        <div style={settingsStyles.warn}>
          当前账号不是 admin，只能查看模型配置入口。API Key 修改建议由管理员操作，避免员工误改导致全员无法生图。
        </div>
      ) : null}

      <ApiConfigCard
        title="图片生成接口"
        desc="用于图生图、批量定向、局部修改。"
        typeLabel="图片模型"
        config={settings.image}
        disabled={!isAdmin}
        onChange={(v) => patch('image', v)}
      />

      <ApiConfigCard
        title="反推 / 识图接口"
        desc="用于反推提示词、图片分析、文字输出。"
        typeLabel="文字/视觉模型"
        config={settings.vision}
        disabled={!isAdmin}
        onChange={(v) => patch('vision', v)}
      />

      <div style={settingsStyles.actions}>
        <button style={settingsStyles.saveBtn} onClick={onSave} disabled={!isAdmin || saving}>
          {saving ? '保存中...' : '保存接口配置'}
        </button>
        <button style={settingsStyles.refreshBtn} onClick={onRefreshModels}>
          刷新模型
        </button>
      </div>

      <div style={settingsStyles.tip}>
        注意：API Key 会保存到 Supabase 的 api_settings 表，由服务端读取，员工页面不会直接把 Key 显示出来。正式上线前，已经截图暴露过的 Key 建议重置。
      </div>
    </section>
  );
}
