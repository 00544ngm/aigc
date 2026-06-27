/**
 * 反推指令 Tab
 *
 * 上传竞品图，AI 输出可复制的中文生图提示词，可直接填入主提示词。
 */

import React from 'react';
import type { RefImage } from '../../_shared/types';
import { previewStyles } from '../../_shared/styles';
import { PrettyUpload, DebouncedTextarea } from '../../_components/PrettyUpload';

export const ReverseTab = React.memo(function ReverseTab({
  reverseImage,
  setReverseImage,
  clearReverseImage,
  reverseTemplate,
  setReverseTemplate,
  reverseOutput,
  setReverseOutput,
  onReversePrompt,
  onUseAsMainPrompt,
  fileToBase64,
}: {
  reverseImage: RefImage | null;
  setReverseImage: (v: RefImage | null) => void;
  clearReverseImage: () => void;
  reverseTemplate: string;
  setReverseTemplate: (v: string) => void;
  reverseOutput: string;
  setReverseOutput: (v: string) => void;
  onReversePrompt: () => void;
  onUseAsMainPrompt: () => void;
  fileToBase64: (file: File) => Promise<string>;
}) {
  return (
    <section className="grid" style={{ marginTop: 16 }}>
      <PrettyUpload
        title="上传图片"
        hint="上传需要分析的图片，系统会输出可复制的生图指令"
        onClear={reverseImage ? clearReverseImage : undefined}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;

          setReverseImage({
            name: file.name,
            base64: await fileToBase64(file),
          });

          e.currentTarget.value = '';
        }}
      />

      {reverseImage ? (
        <div style={previewStyles.singlePreview}>
          <img src={reverseImage.base64} alt={reverseImage.name} style={previewStyles.thumb} />
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={previewStyles.fileName}>{reverseImage.name}</div>
            <button className="btn secondary" style={{ padding: '5px 8px', marginTop: 6 }} onClick={clearReverseImage}>
              移除
            </button>
          </div>
        </div>
      ) : null}

      <label className="label">生图指令模板</label>
      <DebouncedTextarea value={reverseTemplate} onChange={setReverseTemplate} />

      <button className="btn" onClick={onReversePrompt}>
        🔮 分析图片，生成生图指令
      </button>

      <label className="label">输出的生图指令窗口</label>
      <DebouncedTextarea
        value={reverseOutput}
        onChange={setReverseOutput}
        placeholder="输出会显示在这里，可继续编辑"
      />

      <button className="btn secondary" onClick={onUseAsMainPrompt}>
        📝 填入主提示词
      </button>
    </section>
  );
});
