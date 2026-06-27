/**
 * 局部修改 Tab
 *
 * 上传待修改图片 + 调整参考图，写局部修改指令，生图替换局部内容。
 */

import React from 'react';
import type { RefImage } from '../../_shared/types';
import { PrettyUpload, DebouncedTextarea } from '../../_components/PrettyUpload';
import { ImagePreviewList } from '../../_components/ImagePreviewList';

export const EditTab = React.memo(function EditTab({
  editTargetImages,
  setEditTargetImages,
  removeEditTarget,
  clearEditTargets,
  editGuideImages,
  setEditGuideImages,
  removeEditGuide,
  clearEditGuides,
  editPrompt,
  setEditPrompt,
  imageCount,
  setImageCount,
  addFiles,
  onGenerate,
}: {
  editTargetImages: RefImage[];
  setEditTargetImages: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeEditTarget: (index: number) => void;
  clearEditTargets: () => void;
  editGuideImages: RefImage[];
  setEditGuideImages: React.Dispatch<React.SetStateAction<RefImage[]>>;
  removeEditGuide: (index: number) => void;
  clearEditGuides: () => void;
  editPrompt: string;
  setEditPrompt: (v: string) => void;
  imageCount: number;
  setImageCount: (n: number) => void;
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
        title="待修改图片"
        hint="这里放需要被修改的图片。建议优先放标注后的待修改图。"
        multiple
        onClear={editTargetImages.length ? clearEditTargets : undefined}
        onChange={(e) => addFiles(e, setEditTargetImages, editTargetImages)}
      >
        <ImagePreviewList images={editTargetImages} onRemove={removeEditTarget} />
      </PrettyUpload>

      <PrettyUpload
        title="调整参考图"
        hint="这里放替换配件、局部材质、颜色、结构等参考图，可多张。"
        multiple
        onClear={editGuideImages.length ? clearEditGuides : undefined}
        onChange={(e) => addFiles(e, setEditGuideImages, editGuideImages)}
      >
        <ImagePreviewList images={editGuideImages} onRemove={removeEditGuide} />
      </PrettyUpload>

      <label className="label">局部修改指令</label>
      <DebouncedTextarea
        value={editPrompt}
        onChange={setEditPrompt}
        placeholder="例如：请把红圈位置改成参考图里的金属接口，保持主体不变，只替换这个局部配件。"
      />

      <label className="label">生成数量</label>
      <select className="select" value={imageCount} onChange={(e) => setImageCount(Number(e.target.value))}>
        {[1, 2, 3, 4, 5].map((n) => (
          <option key={n} value={n}>
            {n} 张
          </option>
        ))}
      </select>

      <button className="btn" onClick={onGenerate}>
        ✂️ 局部修改立即生图
      </button>
    </section>
  );
});
