/**
 * 图生图 Tab
 *
 * 上传通用参考图，输入主提示词（在外部已渲染），按比例/数量出图。
 * 状态全部由 page.tsx 集中管理，通过 props 注入。
 */

import React from 'react';
import type { RefImage } from '../../_shared/types';
import { controlStyles } from '../../_shared/styles';
import { PrettyUpload } from '../../_components/PrettyUpload';
import { ImagePreviewList } from '../../_components/ImagePreviewList';

export const ImageToImageTab = React.memo(function ImageToImageTab({
  commonRefs,
  setCommonRefs,
  removeCommonRef,
  clearCommonRefs,
  imageCount,
  setImageCount,
  imageRatio,
  setImageRatio,
  imageSize,
  setImageSize,
  addFiles,
  onGenerate,
}: {
  commonRefs: RefImage[];
  setCommonRefs: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeCommonRef: (index: number) => void;
  clearCommonRefs: () => void;
  imageCount: number;
  setImageCount: (n: number) => void;
  imageRatio: string;
  setImageRatio: (v: string) => void;
  imageSize: string;
  setImageSize: (v: string) => void;
  addFiles: (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: React.Dispatch<React.SetStateAction<RefImage[]>>,
    current: RefImage[]
  ) => Promise<void>;
  onGenerate: () => void;
}) {
  return (
    <section className="grid" style={{ marginTop: 16 }}>
      <PrettyUpload
        title="通用参考图"
        hint="支持 PNG / JPG / WEBP，可多选。上传后会显示缩略图。"
        multiple
        onClear={commonRefs.length ? clearCommonRefs : undefined}
        onChange={async (e) => {
          const count = (e.target.files || []).length;
          await addFiles(e, setCommonRefs, commonRefs);
          if (count > 0) setImageCount(count);
        }}
      >
        <ImagePreviewList images={commonRefs} onRemove={removeCommonRef} />
      </PrettyUpload>

      <div style={controlStyles.duoGrid}>
        <div>
          <label className="label">图片比例</label>
          <select className="select sanhe-tech-select" value={imageRatio} onChange={(e) => setImageRatio(e.target.value)}>
            <option value="1:1">1:1 正方形</option>
            <option value="3:4">3:4 纵向</option>
            <option value="4:3">4:3 横向</option>
            <option value="9:16">9:16 竖屏</option>
            <option value="16:9">16:9 横屏</option>
          </select>
        </div>

        <div>
          <label className="label">图片清晰度</label>
          <select className="select sanhe-tech-select" value={imageSize} onChange={(e) => setImageSize(e.target.value)}>
            <option value="1024x1024">1K（1024px）</option>
            <option value="1536x1536">1.5K（1536px）</option>
            <option value="2048x2048">2K（2048px）</option>
          </select>
        </div>
      </div>

      <div style={controlStyles.outputHint}>
        输出参考：{imageRatio} ｜ {imageSize}
      </div>

      <label className="label">生成数量</label>
      <select className="select" value={imageCount} onChange={(e) => setImageCount(Number(e.target.value))}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
          <option key={n} value={n}>
            {n} 张
          </option>
        ))}
      </select>

      <button className="btn" onClick={onGenerate}>
        🎨 图生图立即生图
      </button>
    </section>
  );
});
